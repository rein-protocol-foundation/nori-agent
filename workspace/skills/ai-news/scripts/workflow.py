"""Scheduled AI news. One fixed operation per call, editorial data on stdin only."""

import argparse
from datetime import datetime
from http.client import HTTPException
import json
from pathlib import Path
import re
import subprocess
import sys
import tempfile

sys.path.insert(0, str(Path(__file__).resolve().parent))
import news

ZONE = "America/Los_Angeles"
FIELDS = {"prepare": set(), "candidates": {"offset"}, "evidence": {"id"},
          "preview": {"draft"}, "poster": {"poster"}, "publish": {"revision"}, "status": set()}


def guide(section):
    skill = Path(__file__).resolve().parents[1] / "SKILL.md"
    content = skill.read_text(encoding="utf-8")
    return content.split(f"<!-- {section}-start -->")[1].split(f"<!-- {section}-end -->")[0].strip()


def progress(state, edition_id):
    """Read atomic ledger snapshots without acquiring a running publisher's lock."""
    path = state / "delivery" / (edition_id + ".json")
    started = path.exists()
    result = {"editionId": edition_id, "ledger": str(path), "text": {}, "posters": {}}
    blocked = False
    if started:
        chunks = news.read_json(path)["chunks"]
        if not isinstance(chunks, dict):
            raise news.NewsError("invalid delivery ledger")
        for key, entry in chunks.items():
            group = key.rsplit(":", 1)[0]
            counts = result["text"].setdefault(group, {})
            status = entry["status"]
            counts[status] = counts.get(status, 0) + 1
            blocked |= status != "sent"
    for file in (state / "posters" / edition_id).glob("*.json"):
        data = news.read_json(file)
        statuses = {lang: entry["status"] for lang, entry in data["languages"].items()}
        result["posters"][data["binding"]["platform"]] = statuses
        blocked |= any(s not in ("sent", "ready") for s in statuses.values())
    if result["posters"] and not started:
        blocked = True
    result["next"] = "reconcile" if blocked else "resume" if started else "edit"
    return result


def page(snapshot, offset):
    items = snapshot["candidates"]
    if type(offset) is not int or not 0 <= offset <= len(items):
        raise news.NewsError("invalid candidate offset")
    end = min(offset + 10, len(items))
    return {"candidates": items[offset:end], "nextOffset": end if end < len(items) else None}


def run(root, edition, request, now=None, runner=subprocess.run):
    if not isinstance(request, dict) or not isinstance(request.get("action"), str):
        raise news.NewsError("expected an action")
    action = request["action"]
    if action not in FIELDS or set(request) != FIELDS[action] | {"action"}:
        raise news.NewsError("invalid workflow action or fields")
    now = now or datetime.now(news.UTC)
    eid = news.edition_window(edition, now, ZONE)["editionId"]
    config = news.read_json(root / "config.json")
    news.validate_config(config)
    state = Path(config["stateDirectory"])
    if action == "status":
        return progress(state, eid)
    folder = root / "editions" / eid
    with news.state_lock(folder):
        current = progress(state, eid)
        if current["next"] == "reconcile":
            return current
        frozen = current["next"] == "resume"
        snap = folder / "snapshot.json"
        copy = folder / "draft.json"
        feature = folder / "poster.json"
        checks = folder / "evidence"
        preview = folder / "preview"
        if frozen and (not snap.is_file() or not copy.is_file()):
            raise news.NewsError("missing original materials; reconcile before resuming")
        if action == "prepare" and not snap.exists():
            _, collected = news.collect(state, edition, ZONE, now)
            news.write_json(snap, collected)
        snapshot = news.read_json(snap)
        if (snapshot["editionId"], snapshot["edition"], snapshot["timezone"]) != (eid, edition, ZONE):
            raise news.NewsError("wrong edition snapshot")
        if action == "prepare" and not frozen:
            return {"editionId": eid, "next": "edit", "instructions": guide("scheduled"),
                    "sources": snapshot["sources"], **page(snapshot, 0)}
        if action == "candidates":
            return page(snapshot, request["offset"])
        if action == "evidence":
            key = request["id"]
            if (not isinstance(key, str) or not re.fullmatch("[0-9a-f]{24}", key)
                    or key not in {i["id"] for i in snapshot["candidates"]}):
                raise news.NewsError("unknown candidate")
            path = checks / (key + ".json")
            if not path.exists():
                try:
                    article = news.evidence(snapshot, key)
                except (OSError, ValueError, HTTPException):
                    article = {"id": key, "unavailable": True, "fallback": "Use supported feed facts only or omit."}
                news.write_json(path, article)
            return news.read_json(path)
        # A failed preview can leave text delivered but no committed image. Only
        # allow adding a missing feature before the first poster ledger exists.
        repair = frozen and action == "poster" and not current["posters"] and not feature.exists()
        if frozen and not repair and action not in ("prepare", "publish"):
            raise news.NewsError("delivery started; original materials are frozen")
        if action == "preview":
            draft = request["draft"]
            news.validate(snapshot, draft)
            if any(not (checks / (item["id"] + ".json")).is_file() for item in draft["items"]):
                raise news.NewsError("call evidence for each selected ID before preview")
            messages = news.preview(snapshot, draft, preview)
            news.write_json(copy, draft)
            # A revision invalidates any previously staged feature, even for the same lead.
            feature.unlink(missing_ok=True)
        draft = news.read_json(copy)
        wants_feature = (edition == "daily" and bool(draft["items"]) and "posters" in config
                         and news.posters_enabled(config["posters"], eid))
        failure = preview / "poster-failure.json"
        draft_id = news._fingerprint([snapshot, draft])
        if action == "poster":
            if not wants_feature:
                raise news.NewsError("no poster for this edition")
            with tempfile.TemporaryDirectory(dir=folder) as staging:
                staged = Path(staging) / "poster.json"
                news.write_json(staged, request["poster"])
                try:
                    item = news.poster_item(snapshot, draft, staged)
                    news.render_posters(item, preview / "posters")
                except (news.NewsError, OSError, subprocess.SubprocessError):
                    news.write_json(failure, {"draft": draft_id})
                    raise
                news.write_json(feature, request["poster"])
        poster = news.poster_input(copy)
        revision = news._fingerprint([config, snapshot, draft, news.read_json(poster) if poster.exists() else None])[:20]
        summary = {"editionId": eid, "events": len(draft["items"]), "revision": revision}
        if action == "prepare":
            return {**current, **summary}
        if action == "preview":
            return {**summary, "next": "poster" if wants_feature else "publish",
                    "instructions": guide("feature") if wants_feature else "publish",
                    "messages": messages["slack"], "languages": messages["languages"]}
        if action == "poster":
            return {**summary, "next": "publish", "itemId": item["id"], "feature": True}
        if request["revision"] != revision:
            raise news.NewsError("edition changed; prepare and check the current revision")
        if (not frozen and wants_feature and not feature.exists()
                and not (failure.exists() and news.read_json(failure).get("draft") == draft_id)):
            raise news.NewsError("preview the daily poster before publishing")
        result = news.publish(config, snapshot, draft, True, runner, poster_path=poster)
        return {**summary, **result, "text": progress(state, eid)["text"]}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("edition", choices=("daily", "weekly"))
    args = parser.parse_args()
    try:
        result = run(Path(__file__).resolve().parents[3], args.edition, json.load(sys.stdin))
    except news.NewsError as exc:
        result = {"error": str(exc)}
    except (OSError, ValueError, KeyError, TypeError, AttributeError, subprocess.SubprocessError) as exc:
        result = {"error": type(exc).__name__ + ": check workflow inputs and saved state"}
    print(json.dumps(result, ensure_ascii=False))


if __name__ == "__main__":
    main()
