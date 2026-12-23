"""One scheduled, read-only observation. No agent arguments or general CLI access."""
import contextlib
import datetime as dt
import http.client
import json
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
PROFILE = f"/v1/twitter/user?username={ACCOUNT}"
MAX_BODY = 128 * 1024


class SampleError(ValueError):
    """Only fixed diagnostic codes may reach the journal."""


def counts(data, account):
    if (not isinstance(data, dict) or data.get("error") or data.get("errors")
            or data.get("success", True) is not True or not isinstance(data.get("user"), dict)):
        raise SampleError("provider_error")
    user = data["user"]
    if (user.get("user_id") != account or not isinstance(user.get("username"), str)
            or user["username"].lower() != ACCOUNT):
        raise SampleError("account_mismatch")
    result = tuple(user.get(field) for field in ("followers_count", "following_count", "tweet_count"))
    if any(type(n) is not int or not 0 <= n <= 2**53 - 1 for n in result):
        raise SampleError("invalid_counts")
    return result


def sample(account):
    try:
        key = (Path(os.environ["CREDENTIALS_DIRECTORY"]) / "api-direct-key").read_text("ascii").strip()
    except (KeyError, OSError, UnicodeError):
        raise SampleError("credential_unavailable") from None
    if not key or not key.isprintable() or " " in key:
        raise SampleError("invalid_credential")
    # http.client does not follow redirects, retry or consult browser/proxy settings.
    try:
        with contextlib.closing(http.client.HTTPSConnection("apidirect.io", timeout=12)) as conn:
            conn.request("GET", PROFILE, headers={"X-API-Key": key, "Accept": "application/json"})
            response = conn.getresponse()
            if response.status != 200:
                raise SampleError(f"http_{response.status:d}")
            body = response.read(MAX_BODY + 1)
    except TimeoutError:
        raise SampleError("timeout") from None
    except (OSError, http.client.HTTPException):
        raise SampleError("transport_error") from None
    if len(body) > MAX_BODY:
        raise SampleError("oversized_response")
    try:
        data = json.loads(body)
    except (ValueError, RecursionError):
        raise SampleError("invalid_json") from None
    return counts(data, account)


def eligible(db, account):
    return db.execute("SELECT 1 FROM settings WHERE singleton=1 AND accountId=? AND pauseReason IS NULL",
                      (account,)).fetchone() is not None


def collect(db, ledger, account, now, reader, *, commissioning_day=None):
    local = now.astimezone(LA)
    day = local.date().isoformat()
    if (local.hour, local.minute) != (11, 20) and commissioning_day != day:
        return "skipped"
    if not re.fullmatch(r"[1-9][0-9]{0,19}", account):
        return "skipped"
    if not eligible(db, account):
        return "skipped"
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
        state = collect(db, ledger, os.environ["NORI_GROWTH_ACCOUNT"], dt.datetime.now(dt.timezone.utc), sample,
                        commissioning_day=os.environ.get("NORI_GROWTH_COMMISSION_DAY"))
    if state == "blocked":
        print("growth: binding_or_record_changed", file=sys.stderr)
    return 1 if state == "blocked" else 0


if __name__ == "__main__":
    try:
        sys.exit(main())
    except SampleError as error:
        print(f"growth: {error}", file=sys.stderr)
        sys.exit(1)
    except Exception:
        print("growth: local_error", file=sys.stderr)
        sys.exit(1)
