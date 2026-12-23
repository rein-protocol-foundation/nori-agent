import contextlib
import datetime as dt
import io
import json
from pathlib import Path
import sqlite3
import sys
import unittest
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'deploy/cmo-video'))
import collect as video

START = dt.datetime(2026, 12, 24, 9, 15, tzinfo=video.LA)
ID = 'abcDEFG1234'
CHANNEL = 'UC' + 'A' * 22


class Video(unittest.TestCase):
    def setUp(self):
        self.db = sqlite3.connect(':memory:')
        self.budget = sqlite3.connect(':memory:')
        self.addCleanup(self.db.close)
        self.addCleanup(self.budget.close)
        self.calls = []
        self.db.execute('CREATE TABLE video_releases(video TEXT,start INTEGER)')

    def fetch(self, endpoint, params):
        self.calls.append((endpoint, params))
        if endpoint == 'youtube/video':
            return {'video': {'video_id': ID, 'channel_id': CHANNEL, 'views': 0, 'date': '2026-12-24 17:15:00'}}
        if endpoint == 'youtube/comments':
            return {'comments': [{'video_id': ID, 'text': 'topic', 'author': 'sensitive'},
                                 {'video_id': 'other', 'text': 'unrelated'}]}
        if endpoint == 'youtube/channel':
            return {'channel': {'channel_id': CHANNEL, 'subscriber_count': '1.2K'}}
        return {'articles' if endpoint == 'news/articles' else 'posts': [
            {'url': 'https://x.com/ignore', 'title': 'hidden', 'snippet': 'hidden'},
            {'url': 'https://example.org/' + endpoint, 'title': 'ok', 'snippet': 'ok', 'author': 'sensitive'}]}

    def run_at(self, at, getter=None, day=None):
        with contextlib.redirect_stdout(io.StringIO()):
            return video.collect(self.db, self.budget, at, getter or self.fetch, day)

    def test_daily_rotation_and_restart(self):
        early = START.replace(hour=4)
        self.run_at(early)
        self.assertEqual(self.calls, [])
        self.run_at(early, day='2026-12-24')
        self.run_at(START)
        self.assertEqual(len(self.calls), 3)
        self.run_at(START + dt.timedelta(days=1))
        self.assertEqual(len(self.calls), 11)
        self.assertFalse(any('twitter' in ep or 'sentiment' in str(p) or p.get('pages', 1) != 1 for ep, p in self.calls))
        body = self.db.execute('SELECT body FROM video_digest').fetchone()[0]
        self.assertNotRegex(body, 'hidden|sensitive|x.com')
        self.assertEqual(len(json.loads(body)['sources']), 5)

    def test_owner_windows(self):
        self.db.execute('INSERT INTO video_releases VALUES (?,?)', (ID, int(START.timestamp())))
        for hour in [0, 23, 24, 25, 72, 73, 168, 336, 337]:
            self.run_at(START + dt.timedelta(hours=hour))
        for endpoint, n in [('youtube/video', 4), ('youtube/comments', 2), ('youtube/channel', 4)]:
            self.assertEqual(sum(ep == endpoint for ep, _ in self.calls), n)
        body = self.db.execute('SELECT body FROM video_digest').fetchone()[0]
        self.assertIn('"views": 0', body)
        self.assertIn('topic', body)
        self.assertNotRegex(body, 'sensitive|unrelated')
        with self.assertRaises(video.Failure):
            video.project('youtube/video', {'url': 'other'}, self.fetch('youtube/video', {}))

    def test_failed_and_skipped_windows(self):
        self.db.execute('INSERT INTO video_releases VALUES (?,?)', (ID, int(START.timestamp())))
        def fail(ep, params):
            self.calls.append((ep, params))
            raise TimeoutError('sensitive')
        with contextlib.redirect_stderr(io.StringIO()) as err:
            self.assertGreater(self.run_at(START + dt.timedelta(hours=72), fail), 0)
            self.run_at(START + dt.timedelta(hours=73))
        self.assertNotIn('sensitive', err.getvalue())
        self.assertEqual(sum(ep == 'youtube/video' for ep, _ in self.calls), 1)
        self.assertNotIn(':24', str(self.budget.execute('SELECT slot FROM reads').fetchall()))

    def test_free_cap_utc(self):
        self.run_at(START.replace(hour=4))
        for endpoint, cap in video.LIMITS.items():
            self.assertLess(cap, 50)
            now = dt.datetime(2027, 1, 31, 23, 59, tzinfo=video.UTC)
            self.assertEqual(sum(video.reserve(self.budget, endpoint, str(i), now) for i in range(55)), cap)
            self.assertTrue(video.reserve(self.budget, endpoint, 'new', now + dt.timedelta(minutes=1)))
            self.assertFalse(video.reserve(self.budget, endpoint, 'new', now + dt.timedelta(minutes=2)))

    def test_no_redirect_or_retry(self):
        with patch.object(video.http.client, 'HTTPSConnection') as connect:
            conn = connect.return_value
            conn.getresponse.return_value.status = 302
            with self.assertRaisesRegex(video.Failure, 'http_302'):
                video.request('youtube/video', dict(url=ID), 'fixture')
            connect.assert_called_once_with('apidirect.io', timeout=12)
            conn.request.assert_called_once_with('GET', '/v1/youtube/video?url=' + ID,
                                                headers={'X-API-Key': 'fixture', 'Accept': 'application/json'})
            conn.close.assert_called_once()


if __name__ == '__main__':
    unittest.main()
