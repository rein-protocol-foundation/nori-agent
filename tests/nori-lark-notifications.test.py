import hashlib
import importlib.util
import json
import os
from pathlib import Path
import tempfile
import time
import unittest
from unittest.mock import patch


spec = importlib.util.spec_from_file_location(
    'nori_lark_notifications', Path(__file__).resolve().parents[1] / 'deploy/nori-lark-notifications.py')
notifications = importlib.util.module_from_spec(spec)
spec.loader.exec_module(notifications)


class LarkNotificationsTests(unittest.TestCase):
    def test_only_authentic_automation_posts_pass_alerts_filter(self):
        slack = {'noriBot': 'BOT_NORI', 'axiomBot': 'BOT_AXIOM'}
        cases = [
            ('BOT_NORI', '*:red_circle: 定时任务失败*', True),
            ('BOT_NORI', ':large_green_circle: 定时任务已恢复｜Daily', True),
            ('BOT_NORI', 'Nori 每日 AI 用量 · 2026-11-20 (America/Los_Angeles)', True),
            ('BOT_AXIOM', 'Resolved: Nori · High p95 latency', True),
            ('BOT_AXIOM', 'Nori 每日 AI 用量 · 2026-11-20 (America/Los_Angeles)', False),
            ('BOT_NORI', 'Manual bot reply', False),
            (None, 'Triggered: Nori · High error rate', False),
        ]
        for bot, text, allowed in cases:
            with self.subTest(text=text, bot=bot):
                message = {'type': 'message', 'bot_id': bot, 'text': text}
                self.assertEqual(bool(notifications.automation_alert(message, slack)), allowed)
                message['thread_ts'] = '123.45'
                self.assertIsNone(notifications.automation_alert(message, slack))

    def test_only_new_complete_public_editions_are_delivered(self):
        with tempfile.TemporaryDirectory() as temp:
            result_path = Path(temp, 'daily-2026-11-21.json')
            config = {'newsDeliveryDirectory': temp, 'startTime': time.time() - 10}
            binding = {'messages': {'editionId': result_path.stem, 'languages': ['zh', 'en'],
                                    'discord': ['中文', 'English']}}
            fingerprint = hashlib.sha256(json.dumps(binding, ensure_ascii=False, sort_keys=True).encode()).hexdigest()
            result = {'schemaVersion': 2, 'kind': 'bilingual', 'fingerprint': fingerprint,
                      'binding': binding, 'chunks': {}}
            result_path.write_text(json.dumps(result))
            self.assertEqual(list(notifications.news_messages(config)), [])
            for platform in ('slack', 'discord'):
                for lang in ('zh', 'en'):
                    result['chunks'][f'{platform}:{lang}:0'] = {
                        'status': 'sent', 'receipt': {'messageId': 'receipt'}}
            result_path.write_text(json.dumps(result))
            self.assertEqual(list(notifications.news_messages(config)),
                             [(result_path.stem + ':0', '中文'), (result_path.stem + ':1', 'English')])
            old = config['startTime'] - 10
            os.utime(result_path, (old, old))
            self.assertEqual(list(notifications.news_messages(config)), [])

    def test_lark_roles_and_local_receipts_prevent_duplicate_sends(self):
        groups = {feed: 'oc_' + str(index) * 32 for index, feed in enumerate(notifications.ROLES)}
        with tempfile.TemporaryDirectory() as temp:
            state = Path(temp, 'receipts.json')
            lark = notifications.Lark({'groups': groups})
            ledger = {}
            with patch.object(lark, 'token', side_effect=lambda role: role), \
                    patch.object(notifications, 'request', side_effect=lambda url, token, body: {
                        'code': 0, 'data': {'chat_id': body['receive_id'], 'message_id': 'om_message'}}) as request:
                for feed in groups:
                    self.assertEqual(lark.send(feed, 'event', 'Test', ledger, state), 'om_message')
                    self.assertEqual(lark.send(feed, 'event', 'Test', notifications.read(state), state), 'om_message')
                self.assertEqual([call.args[1] for call in request.call_args_list],
                                 ['community', 'internal', 'internal'])
                self.assertEqual([call.args[2]['receive_id'] for call in request.call_args_list], list(groups.values()))
                self.assertEqual(len({call.args[2]['uuid'] for call in request.call_args_list}), 3)


if __name__ == '__main__':
    unittest.main()
