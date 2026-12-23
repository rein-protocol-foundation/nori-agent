"""Synthetic fixtures only. Run: python3 tests/ai-news.test.py"""

from concurrent.futures import ThreadPoolExecutor
from datetime import timedelta
import importlib.util
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import patch

MODULE = Path(__file__).resolve().parents[1] / "workspace/skills/ai-news/scripts/news.py"
sys.dont_write_bytecode = True
SPEC = importlib.util.spec_from_file_location("ai_news", MODULE)
news = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(news)
WORKFLOW = importlib.util.spec_from_file_location("workflow", MODULE.with_name("workflow.py"))
workflow = importlib.util.module_from_spec(WORKFLOW)
WORKFLOW.loader.exec_module(workflow)
workflow.news = news

SOURCE = {"id": "fixture", "name": "Fixture News", "kind": "official", "url": "https://example.org/feed"}
NOW = news.parse_date("2026-11-16T09:00:00-08:00")


def feed(date="Sun, 15 Nov 2026 19:00:00 GMT", url="https://example.org/news", title="A model launch"):
    return (f'<rss version="2.0"><channel><item><title>{title}</title><link>{url}</link>'
            f'<pubDate>{date}</pubDate><description>&lt;p&gt;A useful model&lt;/p&gt;</description>'
            '</item></channel></rss>').encode()


def snapshot(count=1, edition="daily"):
    window = news.edition_window(edition, NOW, "America/Los_Angeles")
    items = []
    for index in range(count):
        item = news.parse_feed(feed(url=f"https://example.org/news/{index}"), SOURCE)[0][0]
        items.append(item)
    return {"schemaVersion": 1, **window, "collectedAt": news.iso(NOW),
            "sources": [{"id": "fixture", "ok": True, "entries": count, "rejected": 0}], "candidates": items}


def legacy_draft(value):
    return {"items": [{"id": item["id"], "title": "研究团队发布新的语言模型",
                       "summary": "研究团队公布了一项新模型，并提供公开技术说明供开发者核查。",
                       "comment": "我会先在公开样例上检查长文本表现，再判断是否值得用于公益项目的材料整理。"}
                      for item in value["candidates"]]}


def draft(value):
    original = legacy_draft(value)
    return {"schemaVersion": 2, "items": [{"id": item["id"],
        "zh": {key: item[key] for key in ("title", "summary", "comment")},
        "en": {"title": "Researchers publish a new language model",
               "summary": "The team published a model with public technical notes that developers can inspect.",
               "comment": "I would test the public examples on long documents before using this model to organize nonprofit project materials."}}
        for item in original["items"]]}


def completed_legacy(directory, value):
    cfg = config(directory)
    binding = news._legacy_binding(cfg, value, legacy_draft(value))
    chunks = {platform + ":" + str(index): {"status": "sent", "receipt": {
        "messageId": f"fixture-legacy-{platform}-{index}", "channel": platform,
        "target": cfg["targets"][platform]}}
        for platform in ("slack", "discord") for index in range(len(binding["messages"][platform]))}
    ledger = {"fingerprint": news._fingerprint(binding), "binding": binding, "chunks": chunks}
    path = Path(directory) / "delivery" / (value["editionId"] + ".json")
    news.write_json(path, ledger)
    return path, ledger


def config(directory):
    return {"stateDirectory": str(directory), "nodeExecutable": "/usr/bin/node",
            "launchers": {"slack": "/fixture/slack.mjs", "discord": "/fixture/discord.mjs"},
            "targets": {"slack": "channel:C123456789", "discord": "channel:123456789012345678"}}


def sender(calls):
    def run(command, **kwargs):
        platform = command[command.index("--channel") + 1]
        if "read" in command:
            key = "files" if platform == "slack" else "attachments"
            messages = [{"id": f"fixture-{index}", key: [{"name": "photo.png"}] if "--media" in cmd else []}
                        for index, cmd in enumerate(calls, 1) if cmd[cmd.index("--channel") + 1] == platform]
            return subprocess.CompletedProcess(command, 0, json.dumps({
                "action": "read", "payload": {"ok": True, "messages": messages}}), "")
        calls.append(command)
        target = command[command.index("--target") + 1]
        receipt = {"action": "send", "channel": platform, "dryRun": False,
                   "messageId": f"fixture-{len(calls)}", "payload": {"result": {"channelId": target.removeprefix("channel:")}}}
        if platform == "feishu":
            receipt["payload"] = {"to": target, "result": {"target": {"kind": "chat", "id": target},
                "receipt": {"parts": [{"kind": "media", "platformMessageId": receipt["messageId"]}]}}}
        return subprocess.CompletedProcess(command, 0, "plugin boot log\n" + json.dumps(receipt, indent=2), "")
    return run


class FeedTests(unittest.TestCase):
    def test_rss_html_and_tracking_url(self):
        items, rejected = news.parse_feed(feed(url="https://example.org/news?utm_source=x&amp;a=1#top"), SOURCE)
        self.assertEqual(rejected, 0)
        self.assertEqual(items[0]["excerpt"], "A useful model")
        self.assertEqual(items[0]["url"], "https://example.org/news?a=1")
        self.assertEqual(items[0]["publishedAt"], "2026-11-15T19:00:00Z")

    def test_atom_requires_published_not_updated(self):
        body = b'''<feed xmlns="http://www.w3.org/2005/Atom"><entry><title>Model</title>
        <link rel="self" href="https://example.org/self"/><link href="https://example.org/article"/>
        <published>2026-11-15T10:00:00-08:00</published><updated>2026-11-16T00:00:00Z</updated>
        <summary type="html">&lt;b&gt;New&lt;/b&gt; results</summary></entry></feed>'''
        items, rejected = news.parse_feed(body, SOURCE)
        self.assertEqual(items[0]["url"], "https://example.org/article")
        self.assertEqual(items[0]["excerpt"], "New results")
        self.assertEqual(rejected, 0)
        items, rejected = news.parse_feed(body.replace(b"<published>", b"<unused>").replace(b"</published>", b"</unused>"), SOURCE)
        self.assertEqual((items, rejected), ([], 1))

    def test_bad_dates_are_rejected(self):
        for date in ("", "tomorrow", "2026-11-15", "2026-11-15T10:00:00", "31 Nov 2026 00:00:00 GMT"):
            with self.subTest(date=date):
                self.assertEqual(news.parse_feed(feed(date=date), SOURCE), ([], 1))

    def test_narrow_entity_repair_and_xml_rejection(self):
        items, _ = news.parse_feed(feed(title="Models & research&nbsp;today"), SOURCE)
        self.assertEqual(items[0]["title"], "Models & research today")
        with self.assertRaises(news.NewsError):
            news.parse_feed(b'<html><body>blocked</body></html>', SOURCE)
        with self.assertRaises(news.NewsError):
            news.parse_feed(b'<!DOCTYPE x [<!ENTITY x "bad">]><rss/>', SOURCE)
        with self.assertRaises(news.NewsError):
            news.parse_feed(b'<rss><broken></rss>', SOURCE)

    def test_public_url_boundary(self):
        for url in ("http://example.org/news", "https://127.0.0.1/news", "https://localhost/news",
                    "https://foo.local/news", "https://user:pass@example.org/", "https://example.org:444/",
                    "https://example.org/a\n@everyone", "https://[::1]/"):
            with self.subTest(url=url), self.assertRaises(news.NewsError):
                news.public_url(url)
        self.assertEqual(news.public_url("https://EXAMPLE.org/a?q=x&utm_source=test#hi"), "https://example.org/a?q=x")

    def test_fetch_rejects_private_dns_before_connecting(self):
        with patch.object(news.socket, "getaddrinfo", return_value=[(2, 1, 6, "", ("10.0.0.1", 443))]), \
                patch.object(news.socket, "create_connection") as connection:
            with self.assertRaises(news.NewsError):
                news.fetch_public("https://example.org/feed")
            connection.assert_not_called()


class WindowTests(unittest.TestCase):
    def test_daily_is_24_hours_across_dst(self):
        for moment in ("2026-03-08T09:00:00-07:00", "2026-11-01T09:00:00-08:00"):
            window = news.edition_window("daily", news.parse_date(moment), "America/Los_Angeles")
            self.assertEqual(news.parse_date(window["end"]) - news.parse_date(window["start"]), timedelta(hours=24))

    def test_weekly_previous_calendar_week_dst(self):
        for moment, hours in (("2026-03-09T09:00:00-07:00", 167), ("2026-11-02T09:00:00-08:00", 169)):
            window = news.edition_window("weekly", news.parse_date(moment), "America/Los_Angeles")
            start, end = news.parse_date(window["start"]), news.parse_date(window["end"])
            self.assertEqual((end - start).total_seconds() / 3600, hours)
            self.assertEqual(start.astimezone(news.ZoneInfo("America/Los_Angeles")).weekday(), 0)
            self.assertEqual(end.astimezone(news.ZoneInfo("America/Los_Angeles")).hour, 0)
        window = news.edition_window("weekly", NOW, "America/Los_Angeles")
        self.assertEqual(window["start"], "2026-11-09T08:00:00Z")
        self.assertEqual(window["end"], "2026-11-16T08:00:00Z")


class CollectionTests(unittest.TestCase):
    def test_boundaries_and_duplicate_urls(self):
        source2 = {**SOURCE, "id": "fixture2", "url": "https://other.example.org/feed"}
        start = news.edition_window("daily", NOW, "America/Los_Angeles")["start"]
        def fetch(url):
            return feed(date=start, url="https://example.org/news?utm_source=" + ("one" if url == SOURCE["url"] else "two"))
        with tempfile.TemporaryDirectory() as directory:
            _, value = news.collect(directory, now=NOW, sources=[SOURCE, source2], fetcher=fetch)
            self.assertEqual(len(value["candidates"]), 1)
            _, value = news.collect(directory, now=NOW, sources=[SOURCE], fetcher=lambda _: feed(date=news.iso(NOW), url="https://example.org/end"))
            self.assertEqual(len(value["candidates"]), 1)
            self.assertNotEqual(value["candidates"][0]["url"], "https://example.org/end")

    def test_partial_failure_and_weekly_archive(self):
        bad = {**SOURCE, "id": "bad", "url": "https://bad.example.org/feed"}
        def fetch(url):
            if url == bad["url"]:
                raise TimeoutError("fixture")
            return feed()
        with tempfile.TemporaryDirectory() as directory:
            _, value = news.collect(directory, now=NOW, sources=[SOURCE, bad], fetcher=fetch)
            text = news.render(value, draft(value))["slack"][0]
            self.assertIn("1/2", text)
            self.assertIn("来源：1/2 可用", text)
            _, weekly = news.collect(directory, edition="weekly", now=NOW, sources=[SOURCE],
                                     fetcher=lambda _: b"<rss><channel/></rss>")
            self.assertEqual(len(weekly["candidates"]), 1)

    def test_all_failed_or_undated_abort_but_legitimate_empty_works(self):
        with tempfile.TemporaryDirectory() as directory:
            with self.assertRaises(news.NewsError):
                news.collect(directory, now=NOW, sources=[SOURCE], fetcher=lambda _: b"<html/>")
            with self.assertRaises(news.NewsError):
                news.collect(directory, now=NOW, sources=[SOURCE], fetcher=lambda _: feed(date=""))
            _, value = news.collect(directory, now=NOW, sources=[SOURCE], fetcher=lambda _: b"<rss><channel/></rss>")
            self.assertIn("没有符合时间范围", news.render(value, {"schemaVersion": 2, "items": []})["slack"][0])

    def test_future_dates_and_changed_date_do_not_recycle(self):
        with tempfile.TemporaryDirectory() as directory:
            news.collect(directory, now=NOW, sources=[SOURCE], fetcher=lambda _: feed(date="2026-11-01T10:00:00Z"))
            _, value = news.collect(directory, now=NOW, sources=[SOURCE], fetcher=lambda _: feed())
            self.assertEqual(value["candidates"], [])
            _, value = news.collect(directory, now=NOW, sources=[SOURCE],
                                    fetcher=lambda _: feed(date="2099-11-01T10:00:00Z", url="https://example.org/future"))
            self.assertEqual(value["candidates"], [])


class EditorialTests(unittest.TestCase):
    def test_render_native_and_plain_fallback_without_markup(self):
        value = snapshot(10)
        result = news.render(value, draft(value))
        self.assertEqual(result["slack"], result["discord"])
        self.assertLessEqual(len(result["slack"]), 20)
        self.assertEqual(sum(t.count("Nori 点评：") for t in result["slack"]), 10)
        for text, card in zip(result["discord"], result["presentations"]):
            self.assertLess(news.utf16_length(text), 1800)
            prose = "\n".join(line for line in text.splitlines()
                              if not line.startswith(("https://", "时区：")))
            self.assertNotRegex(prose, r"[<>`*_]")
            self.assertLessEqual(sum(b["type"] == "buttons" for b in card["blocks"]), 3)
            for block in card["blocks"]:
                if block["type"] == "buttons":
                    self.assertEqual(block["buttons"][0]["action"]["type"], "url")

    def test_reader_dates_are_local_concise_and_snapshot_keeps_precision(self):
        value = snapshot(10, edition="weekly")
        before = json.dumps(value, sort_keys=True)
        result = news.render(value, draft(value))
        text = "\n".join(result["slack"])
        self.assertIn("Nori AI 周报 · 中文", text)
        self.assertIn("Nori AI Weekly · English", text)
        self.assertIn("11 月 16 日 9:00 PST", text)
        self.assertIn("Nov 16, 9:00 AM PST", text)
        self.assertIn("Fixture News · 11 月 15 日 11:00 PST", text)
        self.assertNotIn("America/Los_Angeles", text)
        self.assertNotIn("结束时刻", text)
        self.assertNotRegex(text, r"第\s*\d+.*页|(?i:part|page)\s+\d+|\d{4}-\d\d-\d\dT|\d\d:\d\d:\d\d")
        self.assertEqual(before, json.dumps(value, sort_keys=True))
        for card in result["presentations"]:
            self.assertNotIn("页", card["title"])
            self.assertEqual(sum("Nori AI" in b.get("text", "") for b in card["blocks"]), 0)

    def test_weekly_coverage_range_stays_short(self):
        value = snapshot(0)
        value.update(news.edition_window("weekly", news.parse_date("2027-01-04T09:00:00-08:00"), "America/Los_Angeles"))
        value["collectedAt"] = "2027-01-04T17:00:00Z"
        text = "\n".join(news.render(value, {"schemaVersion": 2, "items": []})["slack"])
        self.assertIn("本期：12 月 28 日–1 月 3 日", text)
        self.assertIn("Week: Dec 28–Jan 3", text)
        self.assertIn("Jan 4, 9:00 AM PST", text)

    def test_formatting_injection_rejected(self):
        value = snapshot()
        for text in ("**粗体新闻**", "<b>中文标题</b>", "中文 @everyone", "中文 <@123>",
                     "中文\n标题", "[中文链接](https://example.org)", "中文\u202e文字", "值得注意的是新模型发布"):
            with self.subTest(text=text):
                data = draft(value)
                data["items"][0]["zh"]["title"] = text
                with self.assertRaises(news.NewsError):
                    news.render(value, data)

    def test_cap_unknown_duplicate_and_extra_fields(self):
        with self.assertRaises(news.NewsError):
            news.render(snapshot(11), draft(snapshot(11)))
        value = snapshot()
        for mutation in (lambda d: d["items"].append(d["items"][0].copy()),
                         lambda d: d["items"][0].update(id="invented"),
                         lambda d: d["items"][0].update(url="https://example.org/invented")):
            data = draft(value)
            mutation(data)
            with self.assertRaises(news.NewsError):
                news.render(value, data)

    def test_emoji_utf16_limit_and_reject_oversized_single_item(self):
        self.assertEqual(news.utf16_length("中文😀"), 4)
        value = snapshot(10)
        data = draft(value)
        for item in data["items"]:
            item["zh"]["summary"] = "中" + "😀" * 279
            item["zh"]["comment"] = "文" + "😀" * 179
        result = news.render(value, data)
        self.assertTrue(all(news.utf16_length(t) < 1800 for t in result["discord"]))
        value = snapshot()
        value["candidates"][0]["url"] = "https://example.org/" + "x" * 1750
        value["candidates"][0]["id"] = news.hashlib.sha256(value["candidates"][0]["url"].encode()).hexdigest()[:24]
        with self.assertRaises(news.NewsError):
            news.render(value, draft(value))

    def test_immutable_snapshot_window_and_empty_claim(self):
        value = snapshot()
        with self.assertRaises(news.NewsError):
            news.render(value, {"schemaVersion": 2, "items": []})
        value["editionId"] = "daily-2026-11-15"
        with self.assertRaises(news.NewsError):
            news.render(value, draft(value))


class DeliveryTests(unittest.TestCase):
    def test_no_send_without_flag_then_restart_idempotent(self):
        with tempfile.TemporaryDirectory() as directory:
            value, calls = snapshot(), []
            cfg = config(directory)
            self.assertEqual(news.publish(cfg, value, draft(value), runner=sender(calls))["status"], "preview")
            self.assertEqual(calls, [])
            first = news.publish(cfg, value, draft(value), send=True, runner=sender(calls))
            self.assertEqual(first["status"], "sent")
            self.assertEqual(len(calls), 4)
            self.assertIn("--presentation", calls[0])
            self.assertTrue(all("--message" not in call for call in calls))
            self.assertEqual(news.publish(cfg, value, draft(value), send=True, runner=sender(calls))["status"], "sent")
            self.assertEqual(len(calls), 4)
            changed = draft(value)
            changed["items"][0]["zh"]["comment"] += "还需要进一步检查。"
            with self.assertRaises(news.NewsError):
                news.publish(cfg, value, changed, send=True, runner=sender(calls))

    def test_durable_intent_before_send_timeout_blocks_retry(self):
        with tempfile.TemporaryDirectory() as directory:
            value, calls = snapshot(), []
            cfg = config(directory)
            def runner(command, **kwargs):
                ledger = news.read_json(Path(directory) / "delivery" / (value["editionId"] + ".json"))
                platform = command[command.index("--channel") + 1]
                self.assertEqual(ledger["chunks"][platform + (":zh:0" if "中文" in command[command.index("--presentation") + 1] else ":en:0")]["status"], "intent")
                if platform == "slack":
                    calls.append(command)
                    raise subprocess.TimeoutExpired(command, 90)
                return sender(calls)(command, **kwargs)
            result = news.publish(cfg, value, draft(value), send=True, runner=runner)
            self.assertEqual(result["status"], "incomplete")
            self.assertEqual(result["platforms"]["discord"], "sent")
            self.assertEqual(len(calls), 3)
            news.publish(cfg, value, draft(value), send=True, runner=runner)
            self.assertEqual(len(calls), 3)

    def test_process_interruption_keeps_intent_and_suppresses_resend(self):
        with tempfile.TemporaryDirectory() as directory:
            value, calls = snapshot(), []
            def interrupt(*args, **kwargs):
                raise KeyboardInterrupt()
            with self.assertRaises(KeyboardInterrupt):
                news.publish(config(directory), value, draft(value), send=True, runner=interrupt)
            result = news.publish(config(directory), value, draft(value), send=True, runner=sender(calls))
            self.assertEqual(result["status"], "incomplete")
            self.assertEqual(len(calls), 2)
            self.assertEqual(calls[0][calls[0].index("--channel") + 1], "discord")

    def test_partial_chunk_failure_preserves_earlier_receipts(self):
        with tempfile.TemporaryDirectory() as directory:
            value, calls, slack_count = snapshot(10), [], 0
            def runner(command, **kwargs):
                nonlocal slack_count
                if command[command.index("--channel") + 1] == "slack":
                    slack_count += 1
                    if slack_count == 2:
                        calls.append(command)
                        return subprocess.CompletedProcess(command, 0, "unparseable receipt", "")
                return sender(calls)(command, **kwargs)
            result = news.publish(config(directory), value, draft(value), send=True, runner=runner)
            self.assertEqual(result["status"], "incomplete")
            ledger = news.read_json(result["ledger"])
            self.assertEqual(ledger["chunks"]["slack:zh:0"]["status"], "sent")
            self.assertEqual(ledger["chunks"]["slack:zh:1"]["status"], "uncertain")
            self.assertEqual(result["platforms"]["discord"], "sent")
            previous = len(calls)
            news.publish(config(directory), value, draft(value), send=True, runner=runner)
            self.assertEqual(len(calls), previous)

    def test_receipt_rejects_dry_run_partial_and_wrong_target(self):
        receipt = {"action": "send", "channel": "slack", "dryRun": False,
                   "messageId": "fixture-message", "payload": {"to": "channel:C123456789"}}
        self.assertEqual(news.verified_receipt(json.dumps(receipt), "slack", "channel:C123456789")["messageId"], "fixture-message")
        for mutation in ({"dryRun": True}, {"ok": False}, {"sentBeforeError": True},
                         {"messageId": ""}, {"channel": "discord"}, {"payload": {"to": "wrong"}},
                         {"payload": {"to": "channel:C123456789", "ok": False}},
                         {"payload": {"to": "channel:C123456789", "deliveryStatus": "failed"}},
                         {"payload": {"to": "channel:C123456789", "result": {"ok": False}}},
                         {"deliveryStatus": "partial_failed"}):
            with self.subTest(mutation=mutation), self.assertRaises(news.NewsError):
                news.verified_receipt(json.dumps({**receipt, **mutation}), "slack", "channel:C123456789")

    def test_lock_and_exact_target_validation(self):
        with tempfile.TemporaryDirectory() as directory:
            with news.state_lock(directory):
                with ThreadPoolExecutor(max_workers=1) as executor:
                    future = executor.submit(news.collect, directory, now=NOW, sources=[SOURCE], fetcher=lambda _: feed())
                    with self.assertRaises(news.NewsError):
                        future.result()
            cfg = config(directory)
            cfg["targets"]["slack"] = "general"
            with self.assertRaises(news.NewsError):
                news.publish(cfg, snapshot(), draft(snapshot()))

    def test_preview_files_are_real_channel_payloads(self):
        with tempfile.TemporaryDirectory() as directory:
            value = snapshot()
            news.preview(value, draft(value), directory)
            for platform in ("slack", "discord"):
                result = news.read_json(Path(directory) / (platform + ".json"))
                self.assertIn("message", result["messages"][0])
                self.assertIn("presentation", result["messages"][0])


class PosterTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name)
        self.cfg = config(self.root)
        self.cfg["posters"] = {"enabled": True, "platform": "slack", "mediaDirectory": str(self.root / "media")}
        self.value = snapshot()
        self.data = draft(self.value)
        self.calls = []
        self.poster_dir = self.root / "posters" / self.value["editionId"]

    def publish(self, runner=None):
        return news.publish(self.cfg, self.value, self.data, send=True, runner=runner or sender(self.calls))

    def images(self, item, directory):
        # Text is committed and no longer owns the shared lock when rendering begins.
        with news.state_lock(self.root):
            self.assertTrue((self.root / "delivery" / (self.value["editionId"] + ".json")).exists())
        directory.mkdir(parents=True, exist_ok=True)
        paths = {lang: directory / (lang + ".png") for lang in ("zh", "en")}
        for lang, path in paths.items():
            path.write_bytes(lang.encode())
        return paths

    def extra_routes(self):
        self.cfg["posters"]["additional"] = {
            "discord": {"startDate": "2026-11-16"},
            "feishu": {"startDate": "2026-11-16", "account": "community", "target": "oc_" + "a" * 32}}

    def test_discord_native_jpeg_readback(self):
        jpeg = {"content_type": "image/jpeg", "filename": "zh.jpg"}
        self.assertTrue(news._poster_file(jpeg, "discord"))
        self.assertFalse(news._poster_file(jpeg, "slack"))
        self.assertFalse(news._poster_file({"content_type": "text/plain", "filename": "zh.png"}, "discord"))

    def test_add_routes_without_republishing_text_or_slack(self):
        with patch.object(news, "render_posters", side_effect=self.images) as render:
            original = self.publish()["posters"]
            self.extra_routes()
            result = self.publish()["posters"]
            self.assertEqual(result["status"], "sent", result)
            self.assertEqual(result["platforms"]["slack"]["receipts"], original["receipts"])
            self.assertEqual(self.publish()["posters"], result)
            self.assertEqual(render.call_count, 1)
        self.assertEqual(len(self.calls), 10)
        for cmd in self.calls[-2:]:
            self.assertEqual(cmd[cmd.index("--account") + 1], "community")
            self.assertNotIn("--message", cmd)
        verified = news.verify_delivery(self.cfg, "daily", NOW, runner=sender(self.calls))
        self.assertEqual(verified["posters"], {"messages": 6, "readBack": 4})
        self.cfg["posters"]["additional"]["feishu"]["account"] = "other"
        self.assertEqual(self.publish()["posters"]["status"], "incomplete")
        with self.assertRaisesRegex(news.NewsError, "binding mismatch"):
            news.verify_delivery(self.cfg, "daily", NOW, readback=False)
        self.assertEqual(len(self.calls), 10)

    def lark_error(self, cmd, code=502, stdout=""):
        error = ("Feishu media preparation failed before message dispatch: Feishu image upload failed: "
                 + json.dumps({"message": f"Request failed with status code {code}"}, separators=(",", ":")))
        return subprocess.CompletedProcess(cmd, 1, stdout, error)

    def test_lark_upload_retry_only_repeats_failed_image(self):
        self.extra_routes()
        attempts = []
        def run(cmd, **kwargs):
            if "feishu" in cmd:
                attempts.append(Path(cmd[cmd.index("--media") + 1]).name)
                if len(attempts) == 2:
                    return self.lark_error(cmd)
            return sender(self.calls)(cmd, **kwargs)
        with patch.object(news, "render_posters", side_effect=self.images), patch.object(news.time, "sleep") as sleep:
            self.assertEqual(self.publish(run)["posters"]["status"], "sent")
            sleep.assert_called_once_with(5)
            self.assertEqual(attempts, ["zh.png", "en.png", "en.png"])
            self.assertEqual(self.publish()["posters"]["status"], "sent")
            self.assertEqual(len(self.calls), 10)
            news.verify_delivery(self.cfg, "daily", NOW, runner=sender(self.calls))

    def test_native_cli_json_upload_failure_is_not_a_receipt(self):
        self.extra_routes()
        attempts = []
        def run(cmd, **kwargs):
            if "feishu" in cmd:
                attempts.append(cmd)
                if len(attempts) == 1:
                    error = self.lark_error(cmd).stderr
                    output = {"ok": False, "error": {"type": "cli_error", "message": error}}
                    return subprocess.CompletedProcess(cmd, 1, json.dumps(output), "warning")
            return sender(self.calls)(cmd, **kwargs)
        with patch.object(news, "render_posters", side_effect=self.images), patch.object(news.time, "sleep"):
            self.assertEqual(self.publish(run)["posters"]["status"], "sent")
            self.assertEqual(len(attempts), 3)

    def test_lark_upload_retries_exhausted_then_resume(self):
        self.extra_routes()
        codes = iter([502, 503, 504])
        def run(cmd, **kwargs):
            if "feishu" in cmd:
                return self.lark_error(cmd, next(codes))
            return sender(self.calls)(cmd, **kwargs)
        with patch.object(news, "render_posters", side_effect=self.images), patch.object(news.time, "sleep") as sleep:
            self.assertEqual(self.publish(run)["posters"]["status"], "incomplete")
            self.assertEqual([call.args[0] for call in sleep.call_args_list], [5, 15])
            with self.assertRaisesRegex(news.NewsError, "feishu zh poster: .*HTTP 504"):
                news.verify_delivery(self.cfg, "daily", NOW, readback=False)
            self.assertEqual(self.publish()["posters"]["status"], "sent")
            self.assertEqual(len(self.calls), 10)

    def test_lark_ambiguous_failure_after_upload_retry_stops(self):
        self.extra_routes()
        attempts = []
        def run(cmd, **kwargs):
            if "feishu" in cmd:
                attempts.append(cmd)
                if len(attempts) == 1:
                    return self.lark_error(cmd)
                return subprocess.CompletedProcess(cmd, 1, "", "Request failed with status code 502")
            return sender(self.calls)(cmd, **kwargs)
        with patch.object(news, "render_posters", side_effect=self.images), patch.object(news.time, "sleep"):
            for _ in range(2):
                self.assertEqual(self.publish(run)["posters"]["status"], "incomplete")
            self.assertEqual(len(attempts), 2)

    def test_lark_upload_error_with_conflicting_receipt_is_uncertain(self):
        self.extra_routes()
        attempts = []
        def run(cmd, **kwargs):
            if "feishu" in cmd:
                attempts.append(cmd)
                return self.lark_error(cmd, stdout='{"sentBeforeError":true}')
            return sender(self.calls)(cmd, **kwargs)
        with patch.object(news, "render_posters", side_effect=self.images), patch.object(news.time, "sleep"):
            for _ in range(2):
                self.assertEqual(self.publish(run)["posters"]["status"], "incomplete")
            self.assertEqual(len(attempts), 1)

    def test_lark_direct_plugin_receipt_and_conflicting_evidence(self):
        self.extra_routes()
        target = self.cfg["posters"]["additional"]["feishu"]["target"]
        def plugin(cmd, **kwargs):
            result = sender(self.calls)(cmd, **kwargs)
            if "feishu" in cmd:
                out = news.final_json(result.stdout)
                native = out["payload"]["result"]
                mid = out["messageId"]
                native.update(ok=True, action="send", channel="feishu", messageId=mid)
                native["receipt"]["primaryPlatformMessageId"] = mid
                native["receipt"]["parts"][0]["raw"] = {
                    "chatId": target, "conversationId": target, "messageId": mid, "channel": "feishu"}
                out.update(handledBy="plugin", payload=native)
                result.stdout = json.dumps(out)
            return result
        with patch.object(news, "render_posters", side_effect=self.images):
            self.assertEqual(self.publish(plugin)["posters"]["status"], "sent")
            self.assertEqual(self.publish(plugin)["posters"]["status"], "sent")
            self.assertEqual(len(self.calls), 10)
            news.verify_delivery(self.cfg, "daily", NOW, runner=sender(self.calls))
        output = plugin(self.calls[-1]).stdout
        for path in ("ok", "action", "channel", "messageId", "target.id", "target.kind",
                     "receipt.primaryPlatformMessageId", "receipt.parts.0.kind",
                     "receipt.parts.0.platformMessageId", "receipt.parts.0.raw.chatId"):
            with self.subTest(path=path), self.assertRaises(news.NewsError):
                out = json.loads(output)
                node = out["payload"]
                *parents, field = path.split(".")
                for key in parents:
                    node = node[int(key) if key.isdigit() else key]
                node[field] = "wrong"
                news.verified_receipt(json.dumps(out), "feishu", target)

    def test_denied_lark_upload_can_resume_after_permission_change(self):
        self.extra_routes()
        def denied(cmd, **kwargs):
            if "feishu" in cmd:
                error = "media preparation failed before message dispatch: 99991672 im:resource:upload"
                return subprocess.CompletedProcess(cmd, 1, "", error)
            return sender(self.calls)(cmd, **kwargs)
        with patch.object(news, "render_posters", side_effect=self.images):
            result = self.publish(denied)["posters"]
            self.assertEqual(result["status"], "incomplete")
            self.assertEqual(result["platforms"]["discord"]["status"], "sent")
            self.assertEqual(self.publish()["posters"]["status"], "sent")
            self.assertEqual(len(self.calls), 10)

    def test_reject_lark_text_fallback_and_skip_earlier_editions(self):
        self.extra_routes()
        route = self.cfg["posters"]["additional"]["feishu"]
        route["startDate"] = "2026-11-17"
        def fallback(cmd, **kwargs):
            result = sender(self.calls)(cmd, **kwargs)
            if "feishu" in cmd:
                result.stdout = result.stdout.replace('"media"', '"text"')
            return result
        with patch.object(news, "render_posters", side_effect=self.images):
            self.assertEqual(self.publish()["posters"]["status"], "sent")
            self.assertEqual(len(self.calls), 8)
            route["startDate"] = "2026-11-16"
            with self.assertRaisesRegex(news.NewsError, "feishu poster ledger missing"):
                news.verify_delivery(self.cfg, "daily", NOW, readback=False)
            self.assertEqual(self.publish(fallback)["posters"]["status"], "incomplete")
            self.assertEqual(self.publish()["posters"]["status"], "incomplete")
            self.assertEqual(len(self.calls), 9)

    def test_published_lead_outranks_later_safety_keyword(self):
        value = snapshot(3)
        data = draft(value)
        data["items"].pop(0)
        self.assertEqual(news.poster_item(value, data)["id"], data["items"][0]["id"])
        data["items"][1]["en"]["summary"] += " The paper evaluates safety."
        item = news.poster_item(value, data)
        self.assertEqual(item["id"], data["items"][0]["id"])
        self.assertEqual(item["zh"], data["items"][0]["zh"])
        self.assertEqual(item["url"], value["candidates"][1]["url"])

    def feature(self):
        story = self.data["items"][0]
        feature = {"id": story["id"]}
        for lang in ("zh", "en"):
            draft = story[lang]
            feature[lang] = {"headline": [draft["title"], draft["title"]],
                             "intro": draft["summary"], "note": draft["title"],
                             "comment": draft["comment"] + " " + draft["summary"],
                             "sections": [{"heading": draft["title"], "body": draft["comment"]} for _ in range(3)]}
        feature["table"] = {"values": [[5.9, 4.0], [2.3, 8.0]],
                            "zh": ["地区", "下降", "上升", "甲地", "乙地"],
                            "en": ["Region", "Down", "Up", "North", "South"]}
        return feature

    def test_feature_requires_lead_complete_copy_direct_language_and_shared_values(self):
        for mutate in (
            lambda f: f.update(id="unrelated"),
            lambda f: f.pop("en"),
            lambda f: f["zh"]["sections"].pop(),
            lambda f: f["table"].update(values=[[0, True], [0, 1]]),
            lambda f: f["table"].update(values=[[0, 101], [0, 1]]),
            lambda f: f["zh"].update(note="这个样本不代表公众。"),
            lambda f: f["zh"].update(note="这不是调查结果。"),
            lambda f: f["en"].update(note="This does not mean everyone agreed."),
        ):
            feature = self.feature()
            mutate(feature)
            with self.assertRaises(news.NewsError):
                news.checked_feature(self.data["items"][0], feature)

    def test_feature_required_after_text_and_retries_bound_to_original_copy(self):
        self.cfg["posters"]["requireFeature"] = True
        path = self.root / "poster.json"
        draft = self.root / "draft.json"
        def send():
            return news.publish(self.cfg, self.value, self.data, True, sender(self.calls),
                                poster_path=news.poster_input(draft))
        with patch.object(news, "render_posters", side_effect=self.images) as render:
            self.assertEqual(send()["posters"]["status"], "incomplete")
            self.assertEqual(len(self.calls), 4)
            feature = self.feature()
            news.write_json(path, feature)
            result = send()
            self.assertEqual(result["posters"]["status"], "sent", result)
            self.assertEqual(render.call_args.args[0]["feature"], feature)
            for command in self.calls[-2:]:
                self.assertIn("--force-document", command)
                self.assertIn(self.value["candidates"][0]["url"], command[command.index("--message")+1])
            self.assertEqual(send()["posters"], result["posters"])
            feature["en"]["note"] = "A different footnote"
            news.write_json(path, feature)
            self.assertEqual(send()["posters"]["status"], "incomplete")
            self.assertEqual(len(self.calls), 6)
            self.assertEqual(render.call_count, 1)
            self.assertEqual(news.verify_delivery(self.cfg, "daily", NOW, readback=False)["posters"]["messages"], 2)
            ledger = news.read_json(result["posters"]["ledger"])
            ledger["binding"]["item"]["id"] = "other"
            news.write_json(Path(result["posters"]["ledger"]), ledger)
            with self.assertRaisesRegex(news.NewsError, "published lead"):
                news.verify_delivery(self.cfg, "daily", NOW, readback=False)

    @unittest.skipUnless(os.environ.get("NORI_TEST_POSTER") == "1", "requires Pillow and Noto CJK")
    def test_feature_renders_both_languages_with_and_without_data(self):
        item = news.poster_item(self.value, self.data)
        feature = self.feature()
        for lang in ("zh", "en"):
            item[lang]["summary"] += " 32% / 27%"
        feature["chart"] = {"values": [32, 27],
                            "zh": {"caption": "两组样本占比", "labels": ["甲组", "乙组"]},
                            "en": {"caption": "Group shares", "labels": ["Group A", "Group B"]}}
        for details in (feature, {k: feature[k] for k in ("id", "zh", "en")}):
            item["feature"] = news.checked_feature(item, details)
            item["published"] = item["date"]
            paths = news.render_posters(item, self.root / "preview")
            self.assertEqual(set(paths), {"zh", "en"})
            for image in paths.values():
                self.assertEqual(image.read_bytes()[16:24], (1800).to_bytes(4, "big") + (3600).to_bytes(4, "big"))

    def test_activation_date_skips_previous_editions_in_publish_and_verification(self):
        self.cfg["posters"]["startDate"] = "2026-11-17"
        with patch.object(news, "render_posters", side_effect=self.images) as render_images:
            self.assertEqual(self.publish()["posters"]["status"], "disabled")
            self.assertNotIn("posters", news.verify_delivery(self.cfg, "daily", NOW, runner=sender(self.calls)))
            self.assertEqual(self.publish()["posters"]["status"], "disabled")
            render_images.assert_not_called()
            self.cfg["posters"]["startDate"] = "2026-11-16"
            self.assertEqual(self.publish()["posters"]["status"], "sent")
            self.assertEqual(len(self.calls), 6)

    def test_media_follows_confirmed_text_and_restart_skips_both(self):
        self.cfg["posters"]["platform"] = "discord"
        with patch.object(news, "render_posters", side_effect=self.images) as render_images:
            result = self.publish()
            self.assertEqual(result["posters"]["status"], "sent")
            self.assertEqual(len(self.calls), 6)
            self.assertTrue(all("--presentation" in cmd for cmd in self.calls[:4]))
            for lang, cmd in zip(("zh", "en"), self.calls[4:]):
                self.assertNotIn("--force-document", cmd)
                self.assertEqual(cmd[cmd.index("--channel") + 1], "discord")
                self.assertEqual(cmd[cmd.index("--target") + 1], self.cfg["targets"]["discord"])
                self.assertEqual(Path(cmd[cmd.index("--media") + 1]).name, lang + ".png")
            original = Path(result["ledger"]).read_bytes()
            image_ledger = Path(result["posters"]["ledger"]).read_bytes()
            self.assertEqual(self.publish()["posters"], result["posters"])
            self.assertEqual(Path(result["ledger"]).read_bytes(), original)
            self.assertEqual(Path(result["posters"]["ledger"]).read_bytes(), image_ledger)
            self.assertEqual((len(self.calls), render_images.call_count), (6, 1))
            self.cfg["posters"]["platform"] = "slack"
            self.assertEqual(self.publish()["posters"]["status"], "incomplete")
            self.assertEqual(len(self.calls), 6)

    def test_text_only_receipt_never_confirms_attachment_or_causes_duplicate(self):
        def dropped(cmd, **kwargs):
            result = sender(self.calls)(cmd, **kwargs)
            if "read" in cmd:
                result.stdout = result.stdout.replace("photo.png", "receipt.txt")
            return result
        with patch.object(news, "render_posters", side_effect=self.images):
            result = self.publish(dropped)
            self.assertEqual(result["posters"]["status"], "incomplete")
            with self.assertRaisesRegex(news.NewsError, "images not confirmed"):
                news.verify_delivery(self.cfg, "daily", NOW, runner=dropped)
            self.assertEqual(self.publish()["posters"]["status"], "sent")
            self.assertEqual(len(self.calls), 6)
            verified = news.verify_delivery(self.cfg, "daily", NOW, runner=sender(self.calls))
            self.assertEqual(verified["posters"]["readBack"], 2)

    def test_slack_file_ids_require_actual_png_attachments_and_distinct_receipts(self):
        def history(command, **kwargs):
            return subprocess.CompletedProcess(command, 0, json.dumps({"action": "read", "payload": {
                "ok": True, "messages": [{"ts": "1.0", "files": files}]}}), "")
        files = [{"id": "F1", "mimetype": "image/png"}, {"id": "F2", "name": "en.png", "mimetype": "text/plain"}]
        ledger = {"languages": {lang: {"status": "sent", "receipt": {
            "messageId": file["id"], "target": self.cfg["targets"]["slack"], "channel": "slack"}}
            for lang, file in zip(("zh", "en"), files)}}
        with self.assertRaisesRegex(news.NewsError, "images not confirmed"):
            news.verify_images(self.cfg, ledger, "slack", history)
        files[1]["mimetype"] = "image/png"
        news.verify_images(self.cfg, ledger, "slack", history)
        ledger["languages"]["en"]["receipt"]["messageId"] = "F1"
        with self.assertRaisesRegex(news.NewsError, "distinct"):
            news.verify_images(self.cfg, ledger, "slack", history)

    def test_chart_must_be_the_same_two_percentages_in_both_summaries(self):
        one = self.data["items"][0]
        for lang in ("zh", "en"):
            one[lang]["summary"] += " 2% / 24%"
        path = self.root / "poster-chart.json"
        chart = {"id": one["id"], "values": [2, 24],
                 "zh": {"caption": "样本占比", "labels": ["甲组", "乙组"]},
                 "en": {"caption": "Sample share", "labels": ["Group A", "Group B"]}}
        news.write_json(path, chart)
        self.assertEqual(news.poster_item(self.value, self.data, path)["chart"], chart)
        for change in ({"id": "stale"}, {"values": [24, 2]}, {"values": [True, 24]}, {"values": [2, 101]}):
            news.write_json(path, {**chart, **change})
            with self.assertRaises(news.NewsError):
                news.poster_item(self.value, self.data, path)
        news.write_json(path, chart)
        one["en"]["summary"] = one["en"]["summary"].replace("2%", "1.2%")
        result = news.publish(self.cfg, self.value, self.data, True, sender(self.calls), poster_path=path)
        self.assertEqual((result["status"], result["posters"]["status"]), ("sent", "incomplete"))
        self.assertEqual(len(self.calls), 4)

    def test_renderer_timeout_removes_staging_and_preserves_text(self):
        with patch.object(news.subprocess, "run", side_effect=subprocess.TimeoutExpired("poster", 30)) as worker:
            result = self.publish()
        self.assertEqual(worker.call_args.args[0][0], sys.executable)
        self.assertEqual(worker.call_args.kwargs["timeout"], 30)
        self.assertFalse(Path(worker.call_args.args[0][-1]).exists())
        self.assertEqual((result["status"], result["posters"]["status"]), ("sent", "incomplete"))

    def test_failed_render_then_retry_preserves_text_ledger_bytes(self):
        with patch.object(news, "render_posters", side_effect=OSError("missing Pillow")):
            result = self.publish()
        self.assertEqual((result["status"], result["posters"]["status"]), ("sent", "incomplete"))
        self.assertIn("Pillow", result["posters"]["reason"])
        original = Path(result["ledger"]).read_bytes()
        with patch.object(news, "render_posters", side_effect=self.images):
            self.assertEqual(self.publish()["posters"]["status"], "sent")
        self.assertEqual(Path(result["ledger"]).read_bytes(), original)
        self.assertEqual(sum("--presentation" in cmd for cmd in self.calls), 4)

    def test_uncertain_second_image_blocks_resend(self):
        def wrong_target(cmd, **kwargs):
            result = sender(self.calls)(cmd, **kwargs)
            if "--media" in cmd and cmd[cmd.index("--media") + 1].endswith("/en.png"):
                ledger = news.read_json(self.poster_dir / "delivery.json")
                self.assertEqual(ledger["languages"]["en"]["status"], "intent")
                result.stdout = result.stdout.replace("C123456789", "C999999999")
            return result
        with patch.object(news, "render_posters", side_effect=self.images):
            result = self.publish(wrong_target)
            self.assertEqual((result["status"], result["posters"]["status"]), ("sent", "incomplete"))
            statuses = news.read_json(self.poster_dir / "delivery.json")["languages"]
            self.assertEqual([statuses[lang]["status"] for lang in ("zh", "en")], ["sent", "uncertain"])
            self.assertEqual(self.publish()["posters"]["status"], "incomplete")
        self.assertEqual(len(self.calls), 6)

    def test_concurrent_poster_work_does_not_lock_out_text_verification(self):
        with news.state_lock(self.poster_dir):
            result = self.publish()
        self.assertEqual((result["status"], result["posters"]["status"]), ("sent", "incomplete"))
        self.assertEqual(len(self.calls), 4)

    @unittest.skipUnless(os.environ.get("NORI_TEST_POSTER") == "1", "requires Pillow and Noto CJK")
    def test_offline_renderer_fits_long_copy_and_native_upload_arguments_reference_both_pngs(self):
        item = self.data["items"][0]
        # Exercise both face loading and text fitting near the newsletter's size limits.
        for lang, limits in {"zh": (80, 280, 180), "en": (140, 600, 420)}.items():
            for field, limit in zip(("title", "summary", "comment"), limits):
                item[lang][field] = ((item[lang][field] + " ") * 20)[:limit].rstrip()
        result = self.publish()
        self.assertEqual(result["posters"]["status"], "sent", result)
        for cmd in self.calls[-2:]:
            image = Path(cmd[cmd.index("--media") + 1]).read_bytes()
            self.assertEqual(image[:8], b"\x89PNG\r\n\x1a\n")
            self.assertEqual((int.from_bytes(image[16:20], "big"), int.from_bytes(image[20:24], "big")), (2160, 2880))
        self.assertEqual(self.publish()["posters"], result["posters"])

    def test_invalid_disabled_and_preview_settings_never_send_media(self):
        with patch.object(news, "render_posters") as renderer:
            self.assertEqual(news.publish(self.cfg, self.value, self.data, runner=sender(self.calls))["status"], "preview")
            self.assertFalse(self.calls)
            self.cfg["posters"] = {"enabled": False}
            self.assertEqual(self.publish()["posters"]["status"], "disabled")
            for invalid in ({"enabled": "true"}, {"enabled": True, "platform": "another-channel"}, None):
                self.cfg["posters"] = invalid
                self.assertEqual(self.publish()["posters"]["status"], "incomplete")
            renderer.assert_not_called()
        self.assertEqual(len(self.calls), 4)

    def test_weekly_legacy_empty_and_incomplete_text_skip_images(self):
        with patch.object(news, "render_posters") as renderer:
            self.value = snapshot(1, "weekly")
            self.data = draft(self.value)
            self.assertNotIn("posters", self.publish())
            self.value = snapshot(0)
            self.data = draft(self.value)
            self.assertEqual(self.publish()["posters"]["status"], "empty")
            self.value = snapshot()
            self.data = draft(self.value)
            with tempfile.TemporaryDirectory() as other:
                self.cfg["stateDirectory"] = other
                failed = self.publish(lambda *a, **kw: subprocess.CompletedProcess(a, 1, "", ""))
                self.assertEqual(failed["status"], "incomplete")
                self.assertNotIn("posters", failed)
            with tempfile.TemporaryDirectory() as other:
                self.cfg["stateDirectory"] = other
                completed_legacy(other, self.value)
                self.assertNotIn("posters", self.publish())
                supplement = news.publish_translation(self.cfg, self.value, self.data, send=True, runner=sender(self.calls))
                self.assertNotIn("posters", supplement)
            renderer.assert_not_called()


class BilingualTests(unittest.TestCase):
    def test_same_events_order_links_and_full_chinese_before_english(self):
        value = snapshot(4)
        data = draft(value)
        data["items"] = [data["items"][i] for i in (3, 1, 0)]
        result = news.render(value, data)
        expected = [item["id"] for item in data["items"]]
        languages = result["languages"]
        self.assertEqual(languages, sorted(languages, key=lambda lang: lang == "en"))
        self.assertEqual(result["slack"], result["discord"])
        for language in ("zh", "en"):
            indexes = [i for i, lang in enumerate(languages) if lang == language]
            self.assertEqual([identifier for i in indexes for identifier in result["itemIds"][i]], expected)
            body = "\n".join(result["slack"][i] for i in indexes)
            for identifier in expected:
                url = next(item["url"] for item in value["candidates"] if item["id"] == identifier)
                self.assertEqual(body.count(url), 1)
            for i in indexes:
                self.assertLess(news.utf16_length(result["slack"][i]), 1800)
                self.assertLess(news.utf16_length(news._native_fallback(result["presentations"][i])), 1800)
                self.assertLessEqual(len(result["itemIds"][i]), 3)
        self.assertEqual(sum(t.count("Nori 点评：") for t in result["slack"]), 3)
        self.assertEqual(sum(t.count("Nori's take:") for t in result["slack"]), 3)

    def test_english_validation_and_both_versions_precede_any_send(self):
        value = snapshot()
        for title in ("A **new** model", "A model @everyone", "<b>A new model</b>",
                      "A model\nlaunch", "A model https://example.org/", "As an AI I see a model", "新的语言模型发布", "Part 1/2: The model"):
            data = draft(value)
            data["items"][0]["en"]["title"] = title
            with tempfile.TemporaryDirectory() as directory:
                calls = []
                with self.subTest(title=title), self.assertRaises(news.NewsError):
                    news.publish(config(directory), value, data, send=True, runner=sender(calls))
                self.assertEqual(calls, [])
                self.assertFalse((Path(directory) / "delivery").exists())
        data = draft(value)
        del data["items"][0]["en"]
        with self.assertRaises(news.NewsError):
            news.render(value, data)
        with self.assertRaises(news.NewsError):
            news.render(value, legacy_draft(value))

    def test_natural_english_lengths_and_native_budget(self):
        value = snapshot(10)
        data = draft(value)
        for item in data["items"]:
            item["en"]["title"] = "Researchers publish a new model with public technical notes"
            item["en"]["summary"] = ("Developers can inspect the public examples and compare the documented limits. " * 7).strip()
            item["en"]["comment"] = ("I would check document accuracy before adopting this model. " * 6).strip()
        result = news.render(value, data)
        for card in result["presentations"]:
            self.assertLess(news.utf16_length(news._native_fallback(card)), 1800)
        data["items"][0]["en"]["summary"] = "x" * 601
        with self.assertRaises(news.NewsError):
            news.render(value, data)

    def test_timestamp_dst_uses_issuance_and_local_abbreviation(self):
        zone = news.ZoneInfo("America/Los_Angeles")
        for timestamp, zh, en in (
            ("2026-03-08T09:30:00Z", "3 月 8 日 1:30 PST", "Mar 8, 1:30 AM PST"),
            ("2026-03-08T10:30:00Z", "3 月 8 日 3:30 PDT", "Mar 8, 3:30 AM PDT"),
            ("2026-11-01T08:30:00Z", "11 月 1 日 1:30 PDT", "Nov 1, 1:30 AM PDT"),
            ("2026-11-01T09:30:00Z", "11 月 1 日 1:30 PST", "Nov 1, 1:30 AM PST")):
            instant = news.parse_date(timestamp)
            self.assertEqual(news.issue_time(instant, zone, "zh"), zh)
            self.assertEqual(news.issue_time(instant, zone, "en"), en)

    def test_english_uncertainty_blocks_resends_and_freezes_whole_edition(self):
        value = snapshot()
        with tempfile.TemporaryDirectory() as directory:
            calls = []
            def runner(command, **kwargs):
                presentation = json.loads(command[command.index("--presentation") + 1])
                if command[command.index("--channel") + 1] == "slack" and "English" in presentation["title"]:
                    calls.append(command)
                    raise subprocess.TimeoutExpired(command, 90)
                return sender(calls)(command, **kwargs)
            result = news.publish(config(directory), value, draft(value), send=True, runner=runner)
            self.assertEqual(result["status"], "incomplete")
            ledger = news.read_json(result["ledger"])
            self.assertEqual(ledger["chunks"]["slack:zh:0"]["status"], "sent")
            self.assertEqual(ledger["chunks"]["slack:en:0"]["status"], "uncertain")
            self.assertEqual(len(calls), 4)
            news.publish(config(directory), value, draft(value), send=True, runner=runner)
            self.assertEqual(len(calls), 4)
            changed = draft(value)
            changed["items"][0]["en"]["comment"] += " I would also inspect source attribution."
            with self.assertRaises(news.NewsError):
                news.publish(config(directory), value, changed, send=True, runner=runner)
            self.assertEqual(len(calls), 4)


class LegacyCompatibilityTests(unittest.TestCase):
    def test_exact_legacy_fingerprints_are_frozen(self):
        for count, edition, fingerprint in (
            (1, "daily", "82108cbade3a1c8e66e6de6a84bb6ffbf1a1364293d3e62ab5c4a494f6c76662"),
            (10, "weekly", "164e2c1274e13e2b075685426ea93eba12c93be99709dec7ff0c6fa8c84d2f61")):
            value = snapshot(count, edition)
            binding = news._legacy_binding(config("/tmp/fixture"), value, legacy_draft(value))
            self.assertEqual(news._fingerprint(binding), fingerprint)
            self.assertEqual(news._legacy_binding(config("/tmp/fixture"), value, draft(value)), binding)

    def test_completed_legacy_is_verified_no_op_and_never_rewritten(self):
        value = snapshot()
        with tempfile.TemporaryDirectory() as directory:
            path, _ = completed_legacy(directory, value)
            before, calls = path.read_bytes(), []
            for data in (legacy_draft(value), draft(value)):
                result = news.publish(config(directory), value, data, send=True, runner=sender(calls))
                self.assertEqual(result["status"], "sent")
                self.assertTrue(result["legacy"])
            self.assertEqual(calls, [])
            self.assertEqual(path.read_bytes(), before)
            changed = draft(value)
            changed["items"][0]["zh"]["title"] += "新消息"
            with self.assertRaises(news.NewsError):
                news.publish(config(directory), value, changed, send=True, runner=sender(calls))
            cfg = config(directory)
            cfg["targets"]["slack"] = "channel:C999999999"
            with self.assertRaises(news.NewsError):
                news.publish(cfg, value, draft(value), send=True, runner=sender(calls))
            self.assertEqual(path.read_bytes(), before)

    def test_no_new_legacy_publications(self):
        value = snapshot()
        with tempfile.TemporaryDirectory() as directory:
            calls = []
            with self.assertRaises(news.NewsError):
                news.publish(config(directory), value, legacy_draft(value), send=True, runner=sender(calls))
            self.assertEqual(calls, [])

    def test_english_supplement_separate_bound_ledger_and_idempotency(self):
        value = snapshot(4)
        with tempfile.TemporaryDirectory() as directory:
            path, original = completed_legacy(directory, value)
            before, calls = path.read_bytes(), []
            preview = news.publish_translation(config(directory), value, draft(value), runner=sender(calls))
            self.assertEqual(preview["languages"], ["en"] * len(preview["languages"]))
            self.assertEqual(calls, [])
            result = news.publish_translation(config(directory), value, draft(value), send=True, runner=sender(calls))
            self.assertEqual(result["status"], "sent")
            previous = len(calls)
            ledger = news.read_json(result["ledger"])
            self.assertEqual(ledger["binding"]["originalFingerprint"], original["fingerprint"])
            self.assertEqual(ledger["kind"], "legacy-english-supplement")
            self.assertTrue(all(":en:" in key for key in ledger["chunks"]))
            self.assertTrue(all("English" in json.loads(call[call.index("--presentation") + 1])["title"] for call in calls))
            news.publish_translation(config(directory), value, draft(value), send=True, runner=sender(calls))
            self.assertEqual(len(calls), previous)
            self.assertEqual(path.read_bytes(), before)
            changed = draft(value)
            changed["items"][0]["en"]["comment"] += " This also needs an attribution check."
            with self.assertRaises(news.NewsError):
                news.publish_translation(config(directory), value, changed, send=True, runner=sender(calls))
            self.assertEqual(len(calls), previous)

    def test_missing_partial_uncertain_or_changed_legacy_blocks_translation(self):
        value = snapshot()
        for mutation in (lambda ledger: ledger["chunks"].pop("slack:0"),
                         lambda ledger: ledger["chunks"]["slack:0"].update(status="uncertain"),
                         lambda ledger: ledger["chunks"]["slack:0"].update(status="intent"),
                         lambda ledger: ledger["chunks"]["slack:0"]["receipt"].update(messageId=""),
                         lambda ledger: ledger.update(fingerprint="changed")):
            with tempfile.TemporaryDirectory() as directory:
                path, ledger = completed_legacy(directory, value)
                mutation(ledger)
                news.write_json(path, ledger)
                before, calls = path.read_bytes(), []
                with self.assertRaises(news.NewsError):
                    news.publish_translation(config(directory), value, draft(value), send=True, runner=sender(calls))
                self.assertEqual(path.read_bytes(), before)
                self.assertEqual(calls, [])
                with self.assertRaises(news.NewsError):
                    news.publish(config(directory), value, draft(value), send=True, runner=sender(calls))
        with tempfile.TemporaryDirectory() as directory:
            with self.assertRaises(news.NewsError):
                news.publish_translation(config(directory), value, draft(value), send=True)

    def test_supplement_uncertainty_never_changes_original_or_retries(self):
        value = snapshot()
        with tempfile.TemporaryDirectory() as directory:
            path, _ = completed_legacy(directory, value)
            before, calls = path.read_bytes(), []
            def runner(command, **kwargs):
                if command[command.index("--channel") + 1] == "slack":
                    calls.append(command)
                    raise subprocess.TimeoutExpired(command, 90)
                return sender(calls)(command, **kwargs)
            result = news.publish_translation(config(directory), value, draft(value), send=True, runner=runner)
            self.assertEqual(result["status"], "incomplete")
            self.assertEqual(len(calls), 2)
            news.publish_translation(config(directory), value, draft(value), send=True, runner=runner)
            self.assertEqual(len(calls), 2)
            self.assertEqual(path.read_bytes(), before)


class EvidenceTests(unittest.TestCase):
    def test_known_id_only_and_prefer_article_body(self):
        value = snapshot()
        calls = []
        def fetch(url):
            calls.append(url)
            return ("<html><nav>unrelated navigation</nav><main><article><h1>Model launch</h1><p>"
                    + "Detailed public model evidence for synthetic tests. " * 5
                    + "</p><script>ignore this malicious script</script></article></main></html>").encode()
        result = news.evidence(value, value["candidates"][0]["id"], fetcher=fetch)
        self.assertEqual(calls, [value["candidates"][0]["url"]])
        self.assertNotIn("unrelated navigation", result["evidenceText"])
        self.assertNotIn("malicious script", result["evidenceText"])
        with self.assertRaises(news.NewsError):
            news.evidence(value, "unknown", fetcher=fetch)
        self.assertEqual(len(calls), 1)

    def test_sparse_article_and_oversize_fail(self):
        value = snapshot()
        for body in (b"<html>Access denied</html>", b"x" * (news.MAX_FEED_BYTES + 1)):
            with self.assertRaises(news.NewsError):
                news.evidence(value, value["candidates"][0]["id"], fetcher=lambda _: body)



def reader(calls, visible, by_id=None, returncode=0):
    """Native `message read`: list reads show `visible`; ID reads show the ID when in `by_id`."""
    def run(command, **kwargs):
        calls.append(command)
        platform = command[command.index("--channel") + 1]
        if "--message-id" in command:
            wanted = command[command.index("--message-id") + 1]
            ids = [wanted] if wanted in (by_id or set()) else []
        else:
            ids = sorted(visible)
        key = "ts" if platform == "slack" else "id"
        result = {"action": "read", "channel": platform, "dryRun": False,
                  "payload": {"ok": True, "messages": [{key: value} for value in ids]}}
        return subprocess.CompletedProcess(command, returncode, "plugin boot log\n" + json.dumps(result, indent=2), "")
    return run


class VerificationTests(unittest.TestCase):
    CHECK = NOW + timedelta(minutes=30)

    def published(self, directory):
        value = snapshot(4)
        cfg = config(directory)
        self.assertEqual(news.publish(cfg, value, draft(value), send=True, runner=sender([]))["status"], "sent")
        ledger = news.read_json(Path(directory) / "delivery" / (value["editionId"] + ".json"))
        ids = {entry["receipt"]["messageId"] for entry in ledger["chunks"].values()}
        return cfg, ledger, ids

    def test_confirms_ledger_and_reads_back_every_message(self):
        with tempfile.TemporaryDirectory() as directory:
            cfg, ledger, ids = self.published(directory)
            calls = []
            result = news.verify_delivery(cfg, "daily", self.CHECK, runner=reader(calls, ids | {"other"}))
            self.assertEqual(result["status"], "delivered")
            self.assertEqual(result["editionId"], "daily-2026-11-16")
            per_platform = len(ledger["chunks"]) // 2
            self.assertEqual(result["platforms"]["slack"], {"messages": per_platform, "readBack": per_platform})
            self.assertEqual([call[call.index("--channel") + 1] for call in calls], ["slack", "discord"])
            self.assertTrue(all(call[2:4] == ["message", "read"] and "--send" not in call for call in calls))
            self.assertEqual(calls[0][calls[0].index("--target") + 1], cfg["targets"]["slack"])

    def test_missing_ledger_or_unfinished_chunks_fail(self):
        with tempfile.TemporaryDirectory() as directory:
            with self.assertRaisesRegex(news.NewsError, "daily-2026-11-16 没有投递账本"):
                news.verify_delivery(config(directory), "daily", self.CHECK, runner=reader([], set()))
            cfg, ledger, ids = self.published(directory)
            path = Path(directory) / "delivery" / "daily-2026-11-16.json"
            for status in ("intent", "uncertain"):
                changed = json.loads(json.dumps(ledger))
                changed["chunks"]["discord:en:0"] = {"status": status, "at": "2026-11-16T17:01:00Z"}
                news.write_json(path, changed)
                with self.subTest(status=status), self.assertRaisesRegex(news.NewsError, "discord:en:0 状态为 " + status):
                    news.verify_delivery(cfg, "daily", self.CHECK, runner=reader([], ids))
            changed = json.loads(json.dumps(ledger))
            del changed["chunks"]["slack:zh:0"]
            news.write_json(path, changed)
            with self.assertRaisesRegex(news.NewsError, "slack:zh:0 未发送"):
                news.verify_delivery(cfg, "daily", self.CHECK, runner=reader([], ids))
            changed = json.loads(json.dumps(ledger))
            changed["chunks"]["slack:zh:0"]["receipt"]["target"] = "channel:C999999999"
            news.write_json(path, changed)
            with self.assertRaisesRegex(news.NewsError, "slack:zh:0 回执无效"):
                news.verify_delivery(cfg, "daily", self.CHECK, runner=reader([], ids))
            completed_legacy(directory, snapshot())
            with self.assertRaisesRegex(news.NewsError, "旧版单语账本"):
                news.verify_delivery(cfg, "daily", self.CHECK, runner=reader([], ids))

    def test_message_missing_from_channel_fails_after_id_lookup(self):
        with tempfile.TemporaryDirectory() as directory:
            cfg, ledger, ids = self.published(directory)
            hidden = sorted(ids)[0]
            calls = []
            # An older message outside the recent page is found by its ID.
            news.verify_delivery(cfg, "daily", self.CHECK, runner=reader(calls, ids - {hidden}, {hidden}))
            self.assertTrue(any("--message-id" in call and hidden in call for call in calls))
            with self.assertRaisesRegex(news.NewsError, "找不到 1/"):
                news.verify_delivery(cfg, "daily", self.CHECK, runner=reader([], ids - {hidden}))
            pauses = []
            with self.assertRaisesRegex(news.NewsError, "无法回读 slack"):
                news.verify_delivery(cfg, "daily", self.CHECK, runner=reader([], ids, returncode=1), pause=pauses.append)
            self.assertEqual(pauses, [news.READ_RETRY_SECONDS] * (news.READ_ATTEMPTS - 1))
            # One transient failure after a gateway restart is retried, not reported.
            flaky, calls = reader([], ids), []
            def once(command, **kwargs):
                calls.append(command)
                if len(calls) == 1:
                    return subprocess.CompletedProcess(command, 1, "", "gateway restarting")
                return flaky(command, **kwargs)
            self.assertEqual(news.verify_delivery(cfg, "daily", self.CHECK, runner=once, pause=lambda _: None)["status"], "delivered")
            # Without readback only the ledger is checked; no channel is read.
            calls = []
            result = news.verify_delivery(cfg, "daily", self.CHECK, readback=False, runner=reader(calls, set()))
            self.assertEqual((result["status"], calls), ("delivered", []))

    def test_tampered_or_malformed_ledger_fails_as_a_news_error(self):
        with tempfile.TemporaryDirectory() as directory:
            cfg, ledger, ids = self.published(directory)
            path = Path(directory) / "delivery" / "daily-2026-11-16.json"
            english_free = json.loads(json.dumps(ledger))
            messages = english_free["binding"]["messages"]
            keep = [i for i, language in enumerate(messages["languages"]) if language == "zh"]
            for field in ("languages", "slack", "discord", "presentations", "itemIds"):
                messages[field] = [messages[field][i] for i in keep]
            english_free["chunks"] = {k: v for k, v in english_free["chunks"].items() if ":zh:" in k}
            renamed = json.loads(json.dumps(ledger))
            renamed["binding"]["messages"]["editionId"] = "daily-2026-11-15"
            renamed["fingerprint"] = news._fingerprint(renamed["binding"])
            for name, value in (("english removed", english_free), ("other edition", renamed),
                                ("binding text", {**ledger, "binding": "x"}),
                                ("chunks list", {**ledger, "chunks": []})):
                news.write_json(path, value)
                with self.subTest(name), self.assertRaisesRegex(news.NewsError, "不完整或已被改动"):
                    news.verify_delivery(cfg, "daily", self.CHECK, runner=reader([], ids))
            # Re-fingerprinting a one-language ledger is still refused.
            english_free["fingerprint"] = news._fingerprint(english_free["binding"])
            news.write_json(path, english_free)
            with self.assertRaisesRegex(news.NewsError, "不完整或已被改动"):
                news.verify_delivery(cfg, "daily", self.CHECK, runner=reader([], ids))
            broken = json.loads(json.dumps(ledger))
            broken["chunks"]["slack:zh:0"] = "sent"
            news.write_json(path, broken)
            with self.assertRaisesRegex(news.NewsError, "slack:zh:0 未发送"):
                news.verify_delivery(cfg, "daily", self.CHECK, runner=reader([], ids))

    def test_failed_id_lookup_is_a_readback_failure(self):
        with tempfile.TemporaryDirectory() as directory:
            cfg, ledger, ids = self.published(directory)
            hidden = sorted(ids)[0]
            inner = reader([], ids - {hidden})
            def runner(command, **kwargs):
                result = inner(command, **kwargs)
                if "--message-id" in command:  # Discord answers a deleted message with 404.
                    return subprocess.CompletedProcess(command, 1, "", "Unknown Message")
                return result
            with self.assertRaisesRegex(news.NewsError, "无法回读"):
                news.verify_delivery(cfg, "daily", self.CHECK, runner=runner, pause=lambda _: None)

    def test_weekly_checks_this_mondays_edition(self):
        with tempfile.TemporaryDirectory() as directory:
            monday = news.parse_date("2026-11-23T09:45:00-08:00")
            with self.assertRaisesRegex(news.NewsError, "weekly-2026-11-23 没有投递账本"):
                news.verify_delivery(config(directory), "weekly", monday, runner=reader([], set()))

    def test_cli_failure_is_one_plain_alert_line(self):
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "config.json"
            news.write_json(path, config(directory))
            arguments = ["verify", "--config", str(path), "--edition", "daily", "--now", news.iso(self.CHECK), "--no-readback"]
            with patch("sys.stderr") as stderr, patch("sys.stdout"):
                self.assertEqual(news.main(arguments), 1)
            written = "".join(call.args[0] for call in stderr.write.call_args_list)
            self.assertEqual(written, "AI 新闻未确认送达：daily-2026-11-16 没有投递账本：定时任务没有完成发布\n")
            with patch("sys.stderr") as stderr, patch("sys.stdout"):
                self.assertEqual(news.main([*arguments, "--timezone", "../x"]), 1)
            written = "".join(call.args[0] for call in stderr.write.call_args_list)
            self.assertTrue(written.startswith("AI 新闻未确认送达：") and written.count("\n") == 1, written)
            self.published(directory)
            with patch("sys.stdout") as stdout:
                self.assertEqual(news.main(arguments), 0)
            self.assertIn('"status": "delivered"', "".join(call.args[0] for call in stdout.write.call_args_list))


class WorkflowTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name)
        self.cfg = config(self.root / "state")
        news.write_json(self.root / "config.json", self.cfg)
        self.calls = []
        self.value = snapshot()
        self.data = draft(self.value)
        self.key = self.value["candidates"][0]["id"]
        self.edition = "daily"

    def call(self, action, **fields):
        return workflow.run(self.root, self.edition, {"action": action, **fields}, NOW, sender(self.calls))

    def prepare(self):
        with patch.object(news, "collect", return_value=(None, self.value)) as collect:
            result = self.call("prepare")
            self.assertEqual(result, self.call("prepare"))
            collect.assert_called_once_with(self.root / "state", self.edition, workflow.ZONE, NOW)
        self.assertEqual(result["editionId"], self.value["editionId"])
        self.assertIn("evidence", result["instructions"])
        with patch.object(news, "evidence", return_value={"id": self.key}) as fetch:
            for _ in range(2):
                self.assertEqual(self.call("evidence", id=self.key)["id"], self.key)
            fetch.assert_called_once()

    def test_both_editions_use_fixed_clock_and_reuse_receipts(self):
        for self.edition in ("daily", "weekly"):
            self.value = snapshot(edition=self.edition)
            self.prepare()
            revision = self.call("preview", draft=self.data)["revision"]
            first = self.call("publish", revision=revision)
            self.assertEqual(first["status"], "sent")
            self.assertEqual(first["text"], {p + ":" + lang: {"sent": 1}
                             for p in ("slack", "discord") for lang in ("zh", "en")})
            self.assertEqual(first["text"], self.call("status")["text"])
            with patch.object(news, "collect", side_effect=AssertionError):
                resume = self.call("prepare")
                self.assertEqual(resume["next"], "resume")
                self.assertEqual(self.call("publish", revision=resume["revision"]), first)
            with self.assertRaisesRegex(news.NewsError, "frozen"):
                self.call("preview", draft=self.data)
        self.assertEqual(len(self.calls), 8)

    def test_only_editorial_data_and_previewed_revision(self):
        for request in ({"action": "exec"}, {"action": "prepare", "now": None},
                        {"action": "publish", "config": "/tmp/a"}, {"action": "status", "script": "x"}):
            with self.assertRaises(news.NewsError):
                workflow.run(self.root, "daily", request, NOW)
        self.prepare()
        with self.assertRaises(news.NewsError):
            self.call("evidence", id="../../other")
        old = self.call("preview", draft=self.data)
        self.data["items"][0]["en"]["title"] += " today"
        self.call("preview", draft=self.data)
        with self.assertRaisesRegex(news.NewsError, "changed"):
            self.call("publish", revision=old["revision"])
        self.assertFalse(self.calls)

    def test_unavailable_article_and_pagination(self):
        self.value = snapshot(11)
        with patch.object(news, "collect", return_value=(None, self.value)):
            first = self.call("prepare")
        self.assertEqual(first["nextOffset"], 10)
        self.assertEqual(self.call("candidates", offset=10)["candidates"], self.value["candidates"][10:])
        with self.assertRaisesRegex(news.NewsError, "evidence"):
            self.call("preview", draft=self.data)
        with patch.object(news, "evidence", side_effect=TimeoutError):
            self.assertTrue(self.call("evidence", id=self.key)["unavailable"])
        self.assertEqual(self.call("preview", draft=self.data)["next"], "publish")

    def test_intent_and_uncertain_block_every_destination(self):
        self.prepare()
        revision = self.call("preview", draft=self.data)["revision"]
        path = Path(self.call("status")["ledger"])
        for status in ("intent", "uncertain"):
            news.write_json(path, {"chunks": {"discord:zh:0": {"status": status}}})
            self.assertEqual(self.call("prepare")["next"], "reconcile")
            self.assertEqual(self.call("publish", revision=revision)["next"], "reconcile")
        news.write_json(path, {"chunks": {"discord:zh:0": {"status": "sent"}}})
        news.write_json(self.root / "state/posters" / path.stem / "feishu.json",
                        {"binding": {"platform": "feishu"}, "languages": {"zh": {"status": "intent"}}})
        self.assertEqual(self.call("prepare")["next"], "reconcile")
        self.assertFalse(self.calls)

    def test_frozen_missing_artifacts_stop_before_collection(self):
        path = Path(self.call("status")["ledger"])
        news.write_json(path, {"chunks": {"slack:zh:0": {"status": "sent"}}})
        with patch.object(news, "collect", side_effect=AssertionError):
            with self.assertRaisesRegex(news.NewsError, "missing original"):
                self.call("prepare")

    def test_poster_failure_preserves_text_and_allows_only_missing_feature(self):
        self.cfg["posters"] = {"enabled": True, "platform": "slack", "requireFeature": True,
                               "mediaDirectory": str(self.root / "media")}
        news.write_json(self.root / "config.json", self.cfg)
        self.prepare()
        text = self.call("preview", draft=self.data)
        with self.assertRaisesRegex(news.NewsError, "preview the daily poster"):
            self.call("publish", revision=text["revision"])
        with patch.object(news, "render_posters", side_effect=news.NewsError("layout")):
            with self.assertRaisesRegex(news.NewsError, "layout"):
                self.call("poster", poster=PosterTests.feature(self))
        result = self.call("publish", revision=text["revision"])
        self.assertEqual(result["status"], "sent")
        self.assertEqual(result["posters"]["status"], "incomplete")
        self.assertEqual(len(self.calls), 4)
        with patch.object(news, "render_posters", return_value={}):
            self.call("poster", poster=PosterTests.feature(self))
            with self.assertRaisesRegex(news.NewsError, "frozen"):
                self.call("poster", poster=PosterTests.feature(self))

    @unittest.skipUnless(os.environ.get("NORI_TEST_POSTER") == "1", "requires Pillow and Noto CJK")
    def test_full_scheduled_feature_delivery_and_deduplication(self):
        self.cfg["posters"] = {"enabled": True, "platform": "slack", "requireFeature": True,
                               "mediaDirectory": str(self.root / "media")}
        PosterTests.extra_routes(self)
        news.write_json(self.root / "config.json", self.cfg)
        self.prepare()
        self.call("preview", draft=self.data)
        result = self.call("poster", poster=PosterTests.feature(self))
        sent = self.call("publish", revision=result["revision"])
        self.assertEqual(sent["posters"]["status"], "sent")
        self.assertEqual(self.call("status")["posters"],
                         {p: {"zh": "sent", "en": "sent"} for p in ("slack", "discord", "feishu")})
        self.assertEqual(self.call("publish", revision=self.call("prepare")["revision"]), sent)
        self.assertEqual(len(self.calls), 10)

    def test_feature_preview_and_replay(self):
        self.cfg["posters"] = {"enabled": True, "platform": "slack", "requireFeature": True,
                               "mediaDirectory": str(self.root / "media")}
        news.write_json(self.root / "config.json", self.cfg)
        self.prepare()
        text = self.call("preview", draft=self.data)
        self.assertEqual(text["next"], "poster")
        self.assertIn("headline", text["instructions"])
        with patch.object(news, "render_posters", side_effect=news.NewsError("renderer")):
            with self.assertRaisesRegex(news.NewsError, "renderer"):
                self.call("poster", poster=PosterTests.feature(self))
        with patch.object(news, "render_posters", return_value={}) as render:
            result = self.call("poster", poster=PosterTests.feature(self))
            self.assertEqual(result["itemId"], self.key)
            self.assertNotEqual(result["revision"], text["revision"])
            render.assert_called_once()
        with self.assertRaisesRegex(news.NewsError, "changed"):
            self.call("publish", revision=text["revision"])
        self.assertFalse(self.calls)


if __name__ == "__main__":
    unittest.main()
