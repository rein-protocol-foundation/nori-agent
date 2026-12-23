import concurrent.futures
import datetime as dt
from pathlib import Path
import sqlite3
import sys
import tempfile
import json
import os
from unittest.mock import patch
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "deploy/cmo-growth"))
import collect as growth

NOW = dt.datetime(2026, 12, 21, 11, 20, tzinfo=growth.LA)
USER = {"user_id": "42", "username": "ReinFoundation", "followers_count": 0, "following_count": 1, "tweet_count": 2}
PROFILE = {"user": USER}


class TestGrowth(unittest.TestCase):
    def setUp(self):
        directory = tempfile.TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        self.root = Path(directory.name)
        with sqlite3.connect(self.root / "db") as db:
            db.execute("CREATE TABLE settings(singleton INTEGER, accountId TEXT, pauseReason TEXT)")
            db.execute("INSERT INTO settings VALUES(1,'42',NULL)")

    def run_at(self, now=NOW, reader=lambda account: growth.counts(PROFILE, account), account="42", **kwargs):
        db = sqlite3.connect(self.root / "db")
        ledger = sqlite3.connect(self.root / "budget")
        try:
            return growth.collect(db, ledger, account, now, reader, **kwargs)
        finally:
            db.close()
            ledger.close()

    def test_race_restart_and_calendar(self):
        with concurrent.futures.ThreadPoolExecutor(max_workers=4) as pool:
            states = list(pool.map(lambda _: self.run_at(), range(4)))
        self.assertEqual(states.count("ok"), 1)
        self.assertEqual(self.run_at(), "skipped")
        self.assertEqual(self.run_at(NOW + dt.timedelta(days=1)), "ok")
        self.assertEqual(self.run_at(NOW), "skipped")
        self.assertEqual(self.run_at(dt.datetime(2027, 3, 14, 18, 20, tzinfo=dt.timezone.utc)), "ok")
        with sqlite3.connect(self.root / "db") as db:
            self.assertEqual(db.execute("SELECT followers,following,posts FROM account_growth").fetchall(),
                             [(0, 1, 2)] * 3)

    def test_fail_closed(self):
        self.assertEqual(self.run_at(account="99"), "skipped")
        self.assertEqual(self.run_at(NOW + dt.timedelta(minutes=1)), "skipped")
        with sqlite3.connect(self.root / "db") as db:
            db.execute("UPDATE settings SET pauseReason='warning'")
        self.assertEqual(self.run_at(), "skipped")
        self.assertFalse((self.root / "budget").stat().st_size)
        with sqlite3.connect(self.root / "db") as db:
            db.execute("UPDATE settings SET pauseReason=NULL")
        with self.assertRaises(TimeoutError):
            self.run_at(reader=lambda _: (_ for _ in ()).throw(TimeoutError()))
        self.assertEqual(self.run_at(), "skipped")
        self.assertEqual(self.run_at(NOW + dt.timedelta(days=1)), "skipped")

    def test_commissioning_spends_scheduled_allowance(self):
        early = NOW - dt.timedelta(hours=7)
        self.assertEqual(self.run_at(early, commissioning_day="2026-12-20"), "skipped")
        self.assertEqual(self.run_at(early, commissioning_day="2026-12-21"), "ok")
        self.assertEqual(self.run_at(), "skipped")
        self.assertEqual(self.run_at(early + dt.timedelta(days=1), commissioning_day="2026-12-21"), "skipped")

    def test_non_counts(self):
        for change in [{"user_id": "43"}, {"user_id": 42}, {"username": "other"},
                       *[{field: x} for field in ("followers_count", "following_count", "tweet_count")
                         for x in (True, -1, "1", None, 2**53)]]:
            with self.assertRaises(growth.SampleError):
                growth.counts({"user": {**USER, **change}}, "42")
        for value in [None, [], {}, {"user": []}, {**PROFILE, "error": "private"},
                      {**PROFILE, "errors": [1]}, {**PROFILE, "success": False}]:
            with self.assertRaisesRegex(growth.SampleError, "^provider_error$"):
                growth.counts(value, "42")

    def test_network_budget(self):
        key = self.root / "api-direct-key"
        with patch.dict(os.environ, CREDENTIALS_DIRECTORY=str(self.root)), \
                patch.object(growth.http.client, "HTTPSConnection") as connect:
            with self.assertRaisesRegex(growth.SampleError, "credential_unavailable"):
                growth.sample("42")
            key.write_text("invalid\nheader")
            with self.assertRaisesRegex(growth.SampleError, "invalid_credential"):
                growth.sample("42")
            connect.assert_not_called()
            key.write_text("fixture-key\n")
            connection = connect.return_value
            response = connection.getresponse.return_value
            for status, body, reason in [
                    *((s, b"private", f"http_{s}") for s in (302, 401, 403, 429, 500)),
                    (200, b"private", "invalid_json"),
                    (200, b"x" * (growth.MAX_BODY + 1), "oversized_response"),
                    (200, json.dumps(PROFILE).encode(), None)]:
                connect.reset_mock()
                response.status = status
                response.read.return_value = body
                if reason:
                    with self.assertRaisesRegex(growth.SampleError, f"^{reason}$"):
                        growth.sample("42")
                else:
                    self.assertEqual(self.run_at(reader=growth.sample), "ok")
                connect.assert_called_once_with("apidirect.io", timeout=12)
                connection.request.assert_called_once_with("GET", "/v1/twitter/user?username=reinfoundation",
                    headers={"X-API-Key": "fixture-key", "Accept": "application/json"})
                connection.close.assert_called_once()
                if status != 200:
                    response.read.assert_not_called()
            connection.request.side_effect = TimeoutError("private")
            with self.assertRaisesRegex(growth.SampleError, "^timeout$"):
                self.run_at(NOW + dt.timedelta(days=1), reader=growth.sample)
            self.assertEqual(self.run_at(NOW + dt.timedelta(days=2), reader=growth.sample), "skipped")


if __name__ == "__main__":
    unittest.main()
