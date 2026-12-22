"""One scheduled, read-only observation. No agent arguments or general CLI access."""
import contextlib
import datetime as dt
import importlib.metadata
import os
from pathlib import Path
import re
import sqlite3
import sys
from zoneinfo import ZoneInfo

LA = ZoneInfo("America/Los_Angeles")
STATE = Path("/var/lib/nori-cmo-growth")
DATABASE = Path("/var/lib/nori-cmo/editorial.sqlite")
ACCOUNT = "reinfoundation"
SELF_READ = "https://api.x.com/1.1/account/verify_credentials.json"


def counts(data, account):
    if (not isinstance(data, dict) or data.get("errors") or data.get("error")
            or data.get("id_str") != account or str(data.get("screen_name")).lower() != ACCOUNT):
        raise ValueError("unconfirmed account")
    result = tuple(data.get(field) for field in ("followers_count", "friends_count", "statuses_count"))
    if result[0] is None or any(n is not None and (type(n) is not int or not 0 <= n <= 2**53 - 1)
                                for n in result):
        raise ValueError("invalid counts")
    return result


class EndRead(BaseException):
    """Stop even when the pinned client would catch an Exception to retry."""


def read_once(session, command, account):
    # The pinned CLI's first read can already return the signed-in account counts.
    # Finish there. Do not let it proceed to initialization, fallback or another API.
    original = session.request
    used = False
    result = None

    def limited(client, method, url, **kwargs):
        nonlocal used, result
        if (used or method != "GET" or url != SELF_READ or client.retry.count != 0
                or set(kwargs) - {"headers", "timeout"}):
            raise EndRead
        used = True
        try:
            response = original(client, method, url, **kwargs, allow_redirects=False)
            if response.status_code == 200:
                result = counts(response.json(), account)
        except Exception:
            pass
        raise EndRead

    session.request = limited
    try:
        command.main(args=["whoami", "--json"], standalone_mode=False)
    except EndRead:
        if result is not None:
            return result
    finally:
        session.request = original
    raise RuntimeError("no verified sample")


def sample(account):
    if (importlib.metadata.version("twitter-cli") != "0.9.0"
            or importlib.metadata.version("curl-cffi") != "0.17.1"):
        raise RuntimeError("unsupported CLI")
    from curl_cffi.requests import Session
    from twitter_cli.cli import cli
    return read_once(Session, cli, account)


def eligible(db, account):
    return db.execute("SELECT 1 FROM settings WHERE singleton=1 AND accountId=? AND pauseReason IS NULL",
                      (account,)).fetchone() is not None


def collect(db, ledger, account, now, reader):
    local = now.astimezone(LA)
    if (local.hour, local.minute) != (11, 20) or not re.fullmatch(r"[1-9][0-9]{0,19}", account):
        return "skipped"
    if not eligible(db, account):
        return "skipped"
    day = local.date().isoformat()
    stamp = now.astimezone(dt.timezone.utc).isoformat(timespec="seconds")
    # Separate from the editorial DB so queue restores cannot restore a spent allowance.
    with ledger:
        ledger.execute("BEGIN IMMEDIATE")
        ledger.execute("CREATE TABLE IF NOT EXISTS attempts(day TEXT PRIMARY KEY, state TEXT NOT NULL)")
        if ledger.execute("SELECT 1 FROM attempts WHERE day>=? OR state='blocked' LIMIT 1", (day,)).fetchone():
            return "skipped"
        ledger.execute("INSERT INTO attempts VALUES (?, 'blocked')", (day,))
    with db:
        db.execute("""CREATE TABLE IF NOT EXISTS account_growth(
          day TEXT PRIMARY KEY, accountId TEXT NOT NULL, sampledAt TEXT NOT NULL,
          followers INTEGER, following INTEGER, posts INTEGER) STRICT""")
        db.execute("INSERT INTO account_growth(day,accountId,sampledAt) VALUES(?,?,?)", (day, account, stamp))
    if not eligible(db, account):
        return "blocked"
    followers, following, posts = reader(account)
    with db:
        db.execute("BEGIN IMMEDIATE")
        if not eligible(db, account):
            return "blocked"
        updated = db.execute("""UPDATE account_growth SET followers=?,following=?,posts=?
          WHERE accountId=? AND day=? AND sampledAt=? AND followers IS NULL""",
                             (followers, following, posts, account, day, stamp))
        if updated.rowcount != 1:
            return "blocked"
    with ledger:
        ledger.execute("UPDATE attempts SET state='ok' WHERE day=?", (day,))
    return "ok"


def main():
    if len(sys.argv) != 1 or os.environ.get("STATE_DIRECTORY") != str(STATE) or not os.environ.get("INVOCATION_ID"):
        return 2
    with contextlib.closing(sqlite3.connect(f"file:{DATABASE}?mode=rw", uri=True)) as db, \
            contextlib.closing(sqlite3.connect(STATE / "budget.sqlite")) as ledger:
        state = collect(db, ledger, os.environ["NORI_GROWTH_ACCOUNT"], dt.datetime.now(dt.timezone.utc), sample)
    return 1 if state == "blocked" else 0


if __name__ == "__main__":
    try:
        sys.exit(main())
    except Exception:
        sys.exit(1)
