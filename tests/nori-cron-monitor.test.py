import importlib.util
import json
from pathlib import Path
import sqlite3
import tempfile
import unittest

spec = importlib.util.spec_from_file_location('monitor', Path(__file__).parents[1] / 'deploy/nori-cron-monitor.py')
monitor = importlib.util.module_from_spec(spec)
spec.loader.exec_module(monitor)


class GrowthMonitorTests(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.folder = Path(temp.name)
        self.config = {'growthFirstDay': '2026-12-22'}
        self.sent = []
        for key in ('GROWTH_LEDGER', 'GROWTH_DATABASE'):
            self.addCleanup(setattr, monitor, key, getattr(monitor, key))
            setattr(monitor, key, self.folder / key)

    def scan(self, stamp, sender=None):
        now = monitor.datetime.datetime.fromisoformat(stamp).timestamp() * 1000
        def deliver(config, item):
            self.sent.append(item['text'])
            return '123.456'
        monitor.monitor_growth(self.config, self.folder, now, sender or deliver)

    def insert(self, day, status, followers=None, account='private-id'):
        with sqlite3.connect(monitor.GROWTH_LEDGER) as db:
            db.execute('CREATE TABLE IF NOT EXISTS attempts(day, state)')
            db.execute('INSERT INTO attempts VALUES(?,?)', (day, status))
        with sqlite3.connect(monitor.GROWTH_DATABASE) as db:
            db.execute('CREATE TABLE IF NOT EXISTS account_growth(day, accountId, followers)')
            db.execute('CREATE TABLE IF NOT EXISTS settings(singleton PRIMARY KEY, accountId)')
            db.execute("INSERT OR IGNORE INTO settings VALUES(1,'private-id')")
            db.execute('INSERT INTO account_growth VALUES(?,?,?)', (day, account, followers))

    def test_first_day_grace_missed_timer_and_recovery(self):
        self.scan('2026-12-21T23:55-08:00')
        self.scan('2026-12-22T11:21:59-08:00')
        self.assertEqual(self.sent, [])
        self.scan('2026-12-22T11:22-08:00')
        self.assertFalse(monitor.GROWTH_LEDGER.exists())
        self.assertIn('没有采集记录', self.sent[0])
        self.assertIn('11:20 PST', self.sent[0])
        self.scan('2026-12-22T15:00-08:00')
        self.scan('2026-12-23T08:00-08:00')
        self.assertEqual(len(self.sent), 1)
        self.insert('2026-12-23', 'ok', 0)
        self.scan('2026-12-23T11:22-08:00')
        self.assertIn('已恢复', self.sent[-1])
        self.assertEqual(len(self.sent), 2)

    def test_blocked_and_skipped_days_are_one_incident_with_delivery_retry(self):
        self.insert('2026-12-22', 'blocked')
        def offline(*args):
            raise OSError('secret')
        with self.assertRaises(OSError):
            self.scan('2026-12-22T11:22-08:00', offline)
        saved = (self.folder / 'growth.json').read_text()
        self.assertIn('API Direct', json.loads(saved)['outbox'][0]['text'])
        self.assertNotIn('private-id', saved)
        self.assertNotIn('secret', saved)
        self.assertEqual(len(json.loads(saved)['outbox']), 1)
        self.scan('2026-12-22T11:23-08:00')
        self.scan('2026-12-23T11:23-08:00')
        self.assertEqual(len(self.sent), 1)
        self.assertIn('已暂停', self.sent[0])
        self.assertEqual(json.loads((self.folder / 'growth.json').read_text())['outbox'], [])

    def test_account_and_day_must_match_and_missing_is_not_zero(self):
        self.insert('2026-12-22', 'ok', 1)
        self.scan('2026-12-22T11:23-08:00')
        self.assertEqual(self.sent, [])
        self.insert('2026-12-23', 'ok', 2, 'unrelated')
        self.assertIn('粉丝数', monitor.growth_problem('2026-12-23'))
        self.insert('2026-12-24', 'ok', None)
        self.assertIn('粉丝数', monitor.growth_problem('2026-12-24'))
        self.config['growthFirstDay'] = '2027-03-14'
        self.scan('2027-03-14T18:22:00+00:00')
        self.assertIn('11:20 PDT', self.sent[0])

    def test_downtime_cannot_hide_a_missed_day(self):
        self.insert('2026-12-23', 'ok', 3)
        self.scan('2026-12-23T12:00-08:00')
        self.assertIn('2026-12-22', self.sent[0])
        self.scan('2026-12-23T12:01-08:00')
        self.assertIn('已恢复', self.sent[1])

    def test_unreadable_db_rechecked_without_disclosing_errors(self):
        monitor.GROWTH_LEDGER.write_text('private text')
        self.scan('2026-12-22T11:22-08:00')
        self.assertIn('无法核实', self.sent[0])
        self.assertNotIn('private', self.sent[0])
        monitor.GROWTH_LEDGER.unlink()
        self.insert('2026-12-22', 'ok', 1)
        self.scan('2026-12-22T11:23-08:00')
        self.assertIn('已恢复', self.sent[-1])


class MonitorTests(unittest.TestCase):
    def state(self):
        return {'cursors': {'slack': [100, '']}, 'incidents': {}, 'outbox': []}

    def test_credential_notices_are_stage_only_and_delivery_has_its_own_cooldown(self):
        state = {**self.state(), 'journal': {}}
        def event(i, stage):
            return {'__CURSOR': str(i), '__REALTIME_TIMESTAMP': str(1797872400008000 + i * 1000),
                    'MESSAGE': '[plugin] rein_credential_event ' + stage + ' synthetic-private-text'}
        monitor.advance_blocks(state, 'slack', [event(1, 'transcript'), event(2, 'outbound'),
            event(3, 'outbound'), event(4, 'delivered'), event(5, 'unknown')], {})
        self.assertEqual(len(state['outbox']), 3)
        self.assertIn('轮换', state['outbox'][-1]['text'])
        self.assertNotIn('synthetic-private-text', json.dumps(state))
        self.assertEqual(state['journal']['cursor'], '5')
        monitor.advance_blocks(state, 'slack', [event(61001, 'outbound')], {})
        self.assertEqual(len(state['outbox']), 4)

    def test_first_failure_dedup_and_recovery(self):
        state = self.state()
        rows = [('a', 'job', 'error', 101, 'test'), ('b', 'job', 'error', 102, 'test')]
        monitor.advance(state, 'slack', rows)
        monitor.advance(state, 'slack', rows)
        self.assertEqual(len(state['outbox']), 1)
        monitor.advance(state, 'slack', [('c', 'job', 'ok', 103, 'test')])
        self.assertEqual(len(state['outbox']), 2)
        self.assertFalse(state['incidents'])
        self.assertIn('已恢复', state['outbox'][-1]['text'])
        monitor.advance(state, 'slack', [('d', 'job', 'error', 104, 'test')])
        self.assertEqual(len(state['outbox']), 3)

    def test_matching_native_alert_preserves_recovery_and_falls_back_on_uncertainty(self):
        start = 1797872400008
        end = start + 300000
        text = ('定时任务失败\n开始时间：12/21 GMT-8 09:00\n<' + monitor.automation_url(JOB)
                + '|查看运行记录>\n来源：Cron 调度器')
        message = {'user': 'bot', 'text': text}
        self.assertTrue(monitor.matches_native(message, 'bot', JOB, start))
        self.assertFalse(monitor.matches_native(message, 'other', JOB, start))
        self.assertFalse(monitor.matches_native(message, 'bot', JOB, start + 60000))
        self.assertFalse(monitor.matches_native(dict(message, edited=True), 'bot', JOB, start))
        message['text'] = text.replace(monitor.automation_url(JOB), monitor.automation_url(JOB, start))
        self.assertTrue(monitor.matches_native(message, 'bot', JOB, start))
        self.assertFalse(monitor.matches_native(message, 'bot', JOB, start + 1))
        rows = [('r', JOB, 'error', end, 'fixture', start), ('a', JOB, 'ok', end + 60000, 'fixture', end)]
        state = self.state()
        def confirmed(job, started, finished):
            return monitor.matches_native(message, 'bot', job, started)
        monitor.advance(state, 'slack', rows[:1], now=end + 10, confirmed=confirmed)
        self.assertEqual(state['cursors']['slack'], [100, ''])
        monitor.advance(state, 'slack', rows[:1], now=end + 20000, confirmed=confirmed)
        self.assertFalse(state['outbox'])
        self.assertIn('slack:' + JOB, state['incidents'])
        monitor.advance(state, 'slack', rows, confirmed=confirmed)
        self.assertEqual(len(state['outbox']), 1)
        self.assertIn('已恢复', state['outbox'][0]['text'])
        def offline(*args):
            raise OSError('offline')
        for lookup in (offline, lambda *args: False):
            state = self.state()
            monitor.advance(state, 'slack', rows[:1], confirmed=lookup)
            self.assertEqual(len(state['outbox']), 1)

    def test_outbox_survives_failed_delivery(self):
        state = self.state()
        monitor.advance(state, 'slack', [('a', 'job', 'error', 101, 'test')])
        with tempfile.TemporaryDirectory() as folder:
            path = Path(folder) / 'state.json'
            monitor.save(path, state)
            def fail(*args):
                raise OSError('offline')
            with self.assertRaises(OSError):
                monitor.flush({}, state, path, fail)
            persisted = json.loads(path.read_text())
            self.assertEqual(len(persisted['outbox']), 1)
            monitor.flush({}, persisted, path, lambda *args: '123.456')
            self.assertEqual(json.loads(path.read_text())['outbox'], [])

    def test_interrupted_runs_alert_but_skipped_runs_do_not_resolve(self):
        state = self.state()
        monitor.advance(state, 'slack', [
            ('a', 'job', 'interrupted', 101, 'fixture'),
            ('b', 'job', 'skipped', 101, 'fixture'),
        ])
        self.assertEqual(len(state['outbox']), 1)
        self.assertIn('slack:job', state['incidents'])
        monitor.advance(state, 'slack', [('c', 'job', 'ok', 101, 'fixture')])
        self.assertEqual(len(state['outbox']), 2)
        self.assertFalse(state['incidents'])

    def test_card_keeps_untrusted_text_plain_and_localizes_time(self):
        notice = monitor.format_notice('slack', 'fixture-id',
            'TEST-<!channel> *fixture*', 'FAILED', 1794034134092)
        self.assertIn('测试通知', notice['text'])
        self.assertIn('11/06 22:48:54 PST', notice['text'])
        self.assertEqual(notice['blocks'][1]['text']['type'], 'plain_text')
        self.assertIn('<!channel>', notice['blocks'][1]['text']['text'])
        self.assertIn('fixture-id', notice['blocks'][-1]['elements'][0]['text'])

    def test_alert_buttons_open_the_failed_job_and_run_without_starting_a_turn(self):
        for profile in ('slack', 'discord'):
            for kind in ('FAILED', 'RECOVERED'):
                with self.subTest(profile=profile, kind=kind):
                    notice = monitor.format_notice(profile, 'job', 'fixture', kind, 101, 90)
                    button = next(block for block in notice['blocks'] if block['type'] == 'actions')['elements'][0]
                    self.assertEqual(button['url'], 'https://nori-admin.rein-protocol.org/slack/automations'
                                     '?job=job&run=cron%3Ajob%3A90')
                    # OpenClaw acks openclaw:reply_link[:*] link clicks silently; other IDs start a Nori turn.
                    self.assertTrue(button['action_id'].startswith('openclaw:reply_link:'))
        notice = monitor.format_notice('slack', 'job', 'fixture', 'FAILED', 101)
        self.assertEqual(notice['blocks'][3]['elements'][0]['url'],
                         'https://nori-admin.rein-protocol.org/slack/automations?job=job')
        state = self.state()
        monitor.advance(state, 'slack', [('a', JOB, 'error', 101, 'fixture', 95)])
        url = state['outbox'][0]['blocks'][3]['elements'][0]['url']
        self.assertTrue(url.endswith('?job=' + JOB + '&run=cron%3A' + JOB + '%3A95'))
        block = monitor.format_block_notice('slack', JOB, 'fixture', {
            'at': 101, 'rules': ['凭据保护'], 'tools': ['exec'], 'count': 1})
        button = next(b for b in block['blocks'] if b['type'] == 'actions')['elements'][0]
        self.assertEqual(button['url'], 'https://nori-admin.rein-protocol.org/slack/automations?job=' + JOB)
        self.assertTrue(button['action_id'].startswith('openclaw:reply_link:'))

    def test_readonly_receipts_ordered_by_completion(self):
        with tempfile.TemporaryDirectory() as folder:
            path = Path(folder) / 'runtime.sqlite'
            db = sqlite3.connect(path)
            db.executescript('''CREATE TABLE cron_jobs(store_key,job_id,name);
                CREATE TABLE cron_run_receipts(receipt_id,store_key,job_id,status,started_at_ms,finished_at_ms);
                INSERT INTO cron_jobs VALUES('s','j','test');
                INSERT INTO cron_run_receipts VALUES('r','s','j','running',99,NULL);
                INSERT INTO cron_run_receipts VALUES('z','s','j','error',98,102);
                INSERT INTO cron_run_receipts VALUES('a','s','j','ok',101,103);''')
            db.close()
            rows = monitor.collect({'database': str(path)}, 100)
            self.assertEqual([r[0] for r in rows], ['z', 'a'])
            self.assertEqual([r[5] for r in rows], [98, 101])
            with self.assertRaises(sqlite3.OperationalError):
                monitor.collect({'database': str(path.parent / 'missing')}, 0)


JOB = '6c0222c1-192d-4679-8f1b-d29d506f1ccb'


def entry(cursor, at_ms, message):
    return {'__CURSOR': cursor, '__REALTIME_TIMESTAMP': str(at_ms * 1000), 'MESSAGE': message}


def blocked(**fields):
    return '2026-12-07T17:01:49Z [plugins] rein_cron_blocked ' + json.dumps(fields)


class BlockJournalTests(unittest.TestCase):
    def state(self):
        return {'cursors': {}, 'incidents': {}, 'outbox': [], 'journal': {'cursor': '', 'sinceMs': 0}}

    def test_one_notice_per_run_with_rules_and_cursor(self):
        state = self.state()
        now = int(monitor.time.time() * 1000)
        monitor.advance_blocks(state, 'slack', [
            entry('c1', now, 'unrelated gateway line'),
            entry('c2', now, blocked(source='host-guard', agentId='main', jobId=JOB, tool='read', rule='credential')),
            entry('c3', now + 1, blocked(source='host-guard', agentId='main', jobId=JOB, tool='exec', rule='credential')),
            entry('c4', now + 2, blocked(source='run-budget', agentId='main', jobId=JOB, rule='exec-read-streak')),
        ], {JOB: 'nori-ai-news-daily'})
        self.assertEqual(state['journal']['cursor'], 'c4')
        self.assertEqual(len(state['outbox']), 1)
        notice = state['outbox'][0]
        self.assertIn('定时任务被规则拦下', notice['text'])
        self.assertIn('nori-ai-news-daily', notice['text'])
        self.assertIn('凭据保护、运行预算：连续 exec/read 次数 · 3 次', notice['text'])
        self.assertIn('read、exec', json.dumps(notice['blocks'], ensure_ascii=False))
        # The same run keeps logging within the cooldown: no second notice.
        monitor.advance_blocks(state, 'slack', [
            entry('c5', now + 60_000, blocked(source='host-guard', jobId=JOB, tool='read', rule='runtime-read'))], {})
        self.assertEqual(len(state['outbox']), 1)
        # The next day's run alerts again.
        monitor.advance_blocks(state, 'slack', [
            entry('c6', now + 3600_000, blocked(source='host-guard', jobId=JOB, tool='read', rule='runtime-read'))], {})
        self.assertEqual(len(state['outbox']), 2)
        self.assertIn('运行时读取保护', state['outbox'][1]['text'])

    def test_discovery_without_search_cannot_look_like_an_empty_result(self):
        state = self.state()
        now = int(monitor.time.time() * 1000)
        failure = blocked(source='rein-cmo', agentId='cmo-nori', jobId=JOB,
                          tool='rein_cmo_web_search', rule='discovery_search_incomplete')
        monitor.advance_blocks(state, 'slack', [entry('c1', now, failure)], {JOB: 'Discovery'})
        monitor.advance_blocks(state, 'slack', [entry('c2', now + 1, failure)], {JOB: 'Discovery'})
        notice, = state['outbox']
        self.assertIn('Discovery 未完成搜索', notice['text'])
        self.assertIn('网关可能仍显示成功', notice['blocks'][1]['text']['text'])
        self.assertNotIn('被拒绝', notice['blocks'][1]['text']['text'])

    def test_malformed_or_foreign_lines_are_ignored(self):
        state = self.state()
        monitor.advance_blocks(state, 'slack', [
            entry('c1', 1, 'rein_cron_blocked not-json'),
            entry('c2', 1, blocked(source='host-guard', jobId='../../etc', rule='credential')),
            entry('c3', 1, 'rein_router_run_budget {"event":"exhausted"}'),
            {'__CURSOR': 'c4', 'MESSAGE': [0xff, 0xfe]},
        ], {})
        self.assertEqual(state['outbox'], [])
        self.assertEqual(state['journal']['cursor'], 'c4')

    def test_untrusted_fields_stay_plain(self):
        state = self.state()
        monitor.advance_blocks(state, 'slack', [entry('c1', 1, blocked(
            source='host-guard', jobId=JOB, tool='<!channel> `x`', rule='nope'))], {JOB: 'TEST-<!here>'})
        text = json.dumps(state['outbox'][0]['blocks'], ensure_ascii=False)
        self.assertIn('其他规则', text)
        self.assertNotIn('<!channel>', text)
        self.assertEqual(state['outbox'][0]['blocks'][1]['text']['type'], 'plain_text')

    def test_journal_reader_uses_cursor_then_since(self):
        calls = []
        class Result:
            stdout = json.dumps(entry('c9', 5, 'x')) + '\nnot json\n'
        def runner(args, **kwargs):
            calls.append(args)
            return Result()
        entries = monitor.read_journal('nori-slack.service', {'cursor': '', 'sinceMs': 1796600000000}, runner)
        self.assertEqual(len(entries), 1)
        self.assertIn('@1796600000', calls[0])
        monitor.read_journal('nori-slack.service', {'cursor': 'c9', 'sinceMs': 0}, runner)
        self.assertEqual(calls[1][-2:], ['--after-cursor', 'c9'])

    def test_journal_failure_keeps_receipt_alerts(self):
        with tempfile.TemporaryDirectory() as folder:
            database = Path(folder) / 'runtime.sqlite'
            db = sqlite3.connect(database)
            db.executescript('''CREATE TABLE cron_jobs(store_key,job_id,name);
                CREATE TABLE cron_run_receipts(receipt_id,store_key,job_id,status,started_at_ms,finished_at_ms);''')
            db.close()
            config = {'stateDirectory': folder, 'profiles': [{'name': 'slack', 'database': str(database)}],
                      'blockJournal': {'unit': 'missing.service', 'profile': 'slack'}}
            original = monitor.read_journal
            monitor.read_journal = lambda *args: (_ for _ in ()).throw(OSError('no journal'))
            try:
                monitor.run(config)
            finally:
                monitor.read_journal = original
            state = json.loads((Path(folder) / 'state.json').read_text())
            self.assertEqual(state['journal']['cursor'], '')
            self.assertIn('slack', state['cursors'])


if __name__ == '__main__':
    unittest.main()
