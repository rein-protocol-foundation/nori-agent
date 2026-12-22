import concurrent.futures
import datetime as dt
from pathlib import Path
import sqlite3
import sys
import tempfile
import types
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "deploy/cmo-growth"))
import collect as growth

NOW = dt.datetime(2026, 12, 21, 11, 20, tzinfo=growth.LA)
USER = {"id_str": "42", "screen_name": "ReinFoundation", "followers_count": 0, "friends_count": 1}


class TestGrowth(unittest.TestCase):
    def setUp(self):
        directory = tempfile.TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        self.root = Path(directory.name)
        with sqlite3.connect(self.root / "db") as db:
            db.execute("CREATE TABLE settings(singleton INTEGER, accountId TEXT, pauseReason TEXT)")
            db.execute("INSERT INTO settings VALUES(1,'42',NULL)")

    def run_at(self, now=NOW, reader=lambda account: growth.counts(USER, account), account="42"):
        db = sqlite3.connect(self.root / "db")
        ledger = sqlite3.connect(self.root / "budget")
        try:
            return growth.collect(db, ledger, account, now, reader)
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
                             [(0, 1, None)] * 3)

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

    def test_non_counts(self):
        for patch in [{"id_str": "43"}, {"errors": [1]}, {"screen_name": "other"},
                      *[{"followers_count": x} for x in [True, -1, "1", None, 2**53]]]:
            with self.assertRaises(ValueError):
                growth.counts({**USER, **patch}, "42")

    def test_network_budget(self):
        calls = []

        class Session:
            retry = types.SimpleNamespace(count=0)

            def request(self, method, url, **kw):
                calls.append((method, url, kw["allow_redirects"]))
                return types.SimpleNamespace(status_code=status, json=lambda: USER)

        def command(args, standalone_mode):
            self.assertEqual(args, ["whoami", "--json"])
            for _ in range(3):
                try:
                    Session().request(method, url, timeout=5, headers={})
                except Exception:
                    continue
            self.fail("client continued after request")

        for method, url, status in [("POST", growth.SELF_READ, 200), ("GET", "https://example.org", 200),
                                    *[("GET", growth.SELF_READ, s) for s in [302, 401, 403, 429, 500, 200]]]:
            calls.clear()
            cli = types.SimpleNamespace(main=command)
            allowed = method == "GET" and url == growth.SELF_READ
            if allowed and status == 200:
                self.assertEqual(growth.read_once(Session, cli, "42"), (0, 1, None))
            else:
                with self.assertRaises(RuntimeError):
                    growth.read_once(Session, cli, "42")
            self.assertEqual(calls, [(method, url, False)] if allowed else [])


if __name__ == "__main__":
    unittest.main()
