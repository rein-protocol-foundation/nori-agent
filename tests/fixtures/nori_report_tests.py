import importlib.util
import json
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

spec = importlib.util.spec_from_file_location('nori_report', Path(__file__).resolve().parents[2] / 'deploy/nori-report.py')
report = importlib.util.module_from_spec(spec)
spec.loader.exec_module(report)


class ReportTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.path = Path(self.temp.name) / 'reports' / 'event.json'
        self.path.parent.mkdir()
        self.payload = dict(deploymentId='id', revision='b'*40, previousRevision='a'*40,
                            deployedAt='2026-10-28T00:00:00Z', repository='owner/repo',
                            channelId='C123', pullRequests=[dict(number=1, title='Add <@all>', summary='Feature')], commits=[])
        report.save(self.path, {'payload': self.payload})
        self.config = {'reporting': {'backendUrl': 'https://backend.test', 'callerId': 'reporter'}}
        self.credentials = {'backendCredential': 'backend-test', 'slackBotToken': 'slack-test'}

    def test_receipt_failure_retries_without_resending_slack(self):
        with patch.object(report, 'request', side_effect=[{'ok': True}, {'ok': True, 'ts': '123.456'}, OSError()]):
            with self.assertRaises(OSError):
                report.deliver(self.path, self.config, self.credentials)
        self.assertEqual(json.loads(self.path.read_text())['slackTs'], '123.456')
        with patch.object(report, 'request', return_value={'ok': True}) as request:
            report.deliver(self.path, self.config, self.credentials)
            self.assertEqual(request.call_count, 2)
            self.assertFalse(any('slack.com' in call.args[0] for call in request.call_args_list))
        self.assertFalse(self.path.exists())
        self.assertTrue((self.path.parent.parent / 'reported' / self.path.name).exists())

    def test_database_failure_never_posts_to_slack(self):
        with patch.object(report, 'request', side_effect=OSError()) as request:
            with self.assertRaises(OSError):
                report.deliver(self.path, self.config, self.credentials)
            self.assertEqual(request.call_count, 1)
        self.assertTrue(self.path.exists())

    def test_backend_receipt_repairs_local_state(self):
        with patch.object(report, 'request', side_effect=[{'ok': True, 'slackTs': '123.456'}, {'ok': True}]) as request:
            report.deliver(self.path, self.config, self.credentials)
            self.assertEqual(request.call_count, 2)

    def test_untrusted_titles_cannot_ping_users(self):
        text = report.slack_message(self.payload)
        self.assertIn('&lt;@all&gt;', text)
        self.assertNotIn('<@all>', text)

    def test_metadata_includes_all_commits_and_pr_details(self):
        with patch.object(report, 'request', side_effect=[
            {'total_commits': 2, 'commits': [
                {'sha': 'a'*40, 'commit': {'message': 'Add reporting (#22)'}},
                {'sha': 'b'*40, 'commit': {'message': 'Direct fix'}}]},
            [{'number': 22, 'merged_at': '2026-10-28', 'merge_commit_sha': 'a'*40,
              'base': {'ref': 'main'}, 'title': 'Add reporting', 'body': 'Adds Slack notifications'},
             {'number': 23, 'merged_at': '2026-10-29', 'merge_commit_sha': 'c'*40,
              'base': {'ref': 'main'}, 'title': 'Later merge containing this commit', 'body': 'Not deployed'}],
            [],
        ]):
            commits, prs = report.metadata(self.payload, 'owner/repo', {})
        self.assertEqual(len(commits), 2)
        self.assertEqual(prs[0]['number'], 22)
        self.assertEqual(prs[0]['summary'], 'Adds Slack notifications')
        self.assertEqual(len(prs), 1)

    def test_limits_count_utf16_units_like_the_backend(self):
        self.assertEqual(report.clip('a' * 1999 + '\U0001F600', 2000), 'a' * 1999)
        self.assertEqual(report.clip('a' * 1998 + '\U0001F600', 2000), 'a' * 1998 + '\U0001F600')
        self.assertEqual(report.clip('界' * 600, 512), '界' * 512)

    def test_stored_payload_over_the_limit_is_clipped_once_and_resent(self):
        # Issue #287: a 2000-character summary with one emoji is 2001 UTF-16 units; the
        # backend refused it with HTTP 400 on every retry.
        summary = 'a' * 1999 + '\U0001F600'
        self.payload['pullRequests'][0]['summary'] = summary
        report.save(self.path, {'payload': self.payload})
        with patch.object(report, 'request', side_effect=[{'ok': True, 'slackTs': '1.2'}, {'ok': True}]) as request:
            report.deliver(self.path, self.config, self.credentials)
        sent = request.call_args_list[0].args[2]
        self.assertEqual(sent['pullRequests'][0]['summary'], 'a' * 1999)
        self.assertEqual(request.call_args_list[1].args[2]['pullRequests'], sent['pullRequests'])

    def test_payload_within_limits_is_sent_unchanged(self):
        with patch.object(report, 'request', side_effect=[{'ok': True, 'slackTs': '1.2'}, {'ok': True}]) as request:
            report.deliver(self.path, self.config, self.credentials)
        self.assertEqual(request.call_args_list[0].args[2], self.payload)
