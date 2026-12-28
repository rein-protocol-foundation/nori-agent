#!/usr/bin/env python3
"""Independent, read-only Cron receipt watcher with durable Slack outbox."""
import argparse
from contextlib import closing
import datetime
import fcntl
import json
import os
from pathlib import Path
import re
import sqlite3
import subprocess
import time
import urllib.parse
import urllib.request
import uuid
from zoneinfo import ZoneInfo

AUTOMATIONS_URL = 'https://nori-admin.rein-protocol.org/slack/automations'
# OpenClaw's Slack adapter acknowledges this link-button action without starting an agent turn.
# Any other action ID is enqueued to Nori as a button interaction and gets a reply.
LINK_ACTION_ID = 'openclaw:reply_link:cron-history'


def automation_url(job, started=None):
    # The Control UI opens `?job=` directly, whichever agent is selected; `run` picks that run.
    query = {'job': job}
    if started is not None:
        query['run'] = 'cron:' + job + ':' + str(started)
    return AUTOMATIONS_URL + '?' + urllib.parse.urlencode(query)


def format_notice(profile, job, name, kind, finished, started=None):
    recovered = kind == 'RECOVERED'
    title = '🟢 定时任务已恢复' if recovered else '🔴 定时任务失败'
    name = ''.join(c for c in name if c.isprintable())[:120]
    test = name.startswith('TEST-')
    if test:
        title = '🧪 测试通知 · ' + ('已恢复' if recovered else '执行失败')
    stamp = datetime.datetime.fromtimestamp(finished / 1000,
                ZoneInfo('America/Los_Angeles')).strftime('%m/%d %H:%M:%S %Z')
    summary = '最新一次执行已成功，故障已解除。' if recovered else '独立监控确认执行失败，请查看运行记录定位原因。'
    url = automation_url(job, started)
    plain = lambda value: {'type': 'plain_text', 'text': value, 'emoji': True}
    return {
        'text': f'{title}｜{name}\n{summary}\n{stamp} · {profile}',
        'blocks': [
            {'type': 'header', 'text': plain(title)},
            {'type': 'section', 'text': plain(name + '\n' + summary)},
            {'type': 'section', 'fields': [plain('环境\n' + profile.capitalize()),
                                           plain('完成时间\n' + stamp)]},
            {'type': 'actions', 'elements': [{'type': 'button',
                'text': plain('查看运行记录 ↗'), 'url': url,
                'action_id': LINK_ACTION_ID}]},
            {'type': 'context', 'elements': [plain('独立检查器 · 任务 ID ' + job)]},
        ],
    }


# Refusals inside scheduled runs. rein-host-guard and rein-router log one line per refusal or
# budget stop (`rein_cron_blocked {...}`); such a run usually still ends `ok`, so the receipt scan
# above never sees it.
BLOCK_MARK = 'rein_cron_blocked '
BLOCK_COOLDOWN_MS = 30 * 60 * 1000
JOB_ID = re.compile(r'^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$')
DISCOVERY_INCOMPLETE = 'Discovery 未完成搜索'
RULES = {
    ('rein-cmo', 'discovery_search_incomplete'): DISCOVERY_INCOMPLETE,
    ('host-guard', 'credential'): '凭据保护',
    ('host-guard', 'runtime-read'): '运行时读取保护',
    ('host-guard', 'deletion'): '删除保护',
    ('host-guard', 'workdir'): '工作目录检查',
    ('run-budget', 'tool-calls'): '运行预算：工具调用次数',
    ('run-budget', 'prompt-tokens'): '运行预算：token 上限',
    ('run-budget', 'exec-read-streak'): '运行预算：连续 exec/read 次数',
    ('run-budget', 'tool-framework-error'): '运行预算：工具框架错误',
}


def parse_block(message):
    if isinstance(message, list):  # journald encodes non-UTF-8 messages as byte arrays
        message = bytes(message).decode('utf-8', 'replace')
    if not isinstance(message, str) or BLOCK_MARK not in message:
        return None
    try:
        value = json.loads(message.split(BLOCK_MARK, 1)[1])
    except ValueError:
        return None
    job = value.get('jobId') if isinstance(value, dict) else None
    if not isinstance(job, str) or not JOB_ID.match(job):
        return None
    source = value.get('source') if value.get('source') in ('host-guard', 'run-budget', 'rein-cmo') else 'other'
    rule = RULES.get((source, value.get('rule')), '其他规则')
    tool = ''.join(c for c in str(value.get('tool') or '') if c.isalnum() or c in '_-.')[:64]
    return {'job': job, 'rule': rule, 'tool': tool}


def read_journal(unit, position, runner=subprocess.run):
    args = ['journalctl', '--unit', unit, '--output', 'json', '--no-pager',
            '--output-fields', 'MESSAGE']
    if position.get('cursor'):
        args += ['--after-cursor', position['cursor']]
    else:
        args += ['--since', '@' + str(position['sinceMs'] // 1000)]
    result = runner(args, capture_output=True, text=True, timeout=60, check=True)
    entries = []
    for line in result.stdout.splitlines():
        try:
            entries.append(json.loads(line))
        except ValueError:
            continue
    return entries


# Only a fixed stage crosses the journal boundary. No excerpt, session, command or match.
CREDENTIAL_EVENT = re.compile(r'\brein_credential_event (transcript|outbound|delivered)\b')
CREDENTIAL_ACTIONS = {
    'transcript': '会话写入前发现疑似凭据并脱敏。检查工具输出，避免回显凭据。',
    'outbound': '外发前拦截疑似凭据。检查原任务并改用脱敏摘要。',
    'delivered': '已发送的消息疑似包含凭据。立即限制消息可见性，核实后撤销并轮换相关凭据，检查使用记录。',
}


def credential_notice(state, entry, at):
    message = entry.get('MESSAGE')
    if isinstance(message, list):
        message = bytes(message).decode('utf-8', 'replace')
    hit = CREDENTIAL_EVENT.search(message) if isinstance(message, str) else None
    if not hit:
        return
    stage = hit.group(1)
    notified = state.setdefault('credentialNotices', {})
    # Separate cooldowns so a prevention notice never suppresses a possible actual leak.
    if stage in notified and at - notified[stage] < 60000:
        return
    notified[stage] = at
    event_id = str(uuid.uuid5(uuid.NAMESPACE_URL, 'nori-credential:' + stage + ':' + str(at)))
    stamp = datetime.datetime.fromtimestamp(at / 1000, ZoneInfo('America/Los_Angeles')).strftime('%m/%d %H:%M:%S %Z')
    state['outbox'].append({'id': event_id, 'text': f'Nori 凭据安全提醒 · {stamp}\n{CREDENTIAL_ACTIONS[stage]}'})


def advance_blocks(state, profile, entries, names):
    position = state['journal']
    found = {}
    for entry in entries:
        if entry.get('__CURSOR'):
            position['cursor'] = entry['__CURSOR']
        try:
            at = int(entry.get('__REALTIME_TIMESTAMP')) // 1000
        except (TypeError, ValueError):
            at = int(time.time() * 1000)
        credential_notice(state, entry, at)
        block = parse_block(entry.get('MESSAGE'))
        if not block:
            continue
        item = found.setdefault(block['job'], {'count': 0, 'rules': [], 'tools': [], 'at': at,
                                               'cursor': entry.get('__CURSOR', '')})
        item['count'] += 1
        for key, value in (('rules', block['rule']), ('tools', block['tool'])):
            if value and value not in item[key]:
                item[key].append(value)
    notified = state.setdefault('blockNotices', {})
    for job, item in found.items():
        if job in notified and item['at'] - notified[job] < BLOCK_COOLDOWN_MS:
            continue
        notified[job] = item['at']
        event_id = str(uuid.uuid5(uuid.NAMESPACE_URL,
                       'nori-cron-monitor:block:' + profile + ':' + job + ':' + item['cursor']))
        state['outbox'].append({'id': event_id, **format_block_notice(
            profile, job, names.get(job, job), item)})
    # Forget cooldowns after a day so the state file stays small.
    horizon = int(time.time() * 1000) - 24 * 3600 * 1000
    for job in [job for job, at in notified.items() if at < horizon]:
        del notified[job]


def format_block_notice(profile, job, name, item):
    name = ''.join(c for c in name if c.isprintable())[:120]
    title = '🟠 定时任务被规则拦下'
    stamp = datetime.datetime.fromtimestamp(item['at'] / 1000,
                ZoneInfo('America/Los_Angeles')).strftime('%m/%d %H:%M:%S %Z')
    rules = '、'.join(item['rules'][:4]) or '未知规则'
    tools = '、'.join(item['tools'][:4]) or '—'
    summary = ('运行中的工具调用被拒绝，这次运行可能没有完成，但执行记录仍可能显示成功。'
               '请查看运行记录；如属正常需要，调整该任务的权限例外或运行预算。')
    if DISCOVERY_INCOMPLETE in item['rules']:
        title = '🔴 定时任务未完成搜索'
        summary = ('本轮没有成功执行搜索，网关可能仍显示成功。请核对 CMO 运行记录、工具权限和搜索服务。'
                   '成功搜索但没有合适候选时不会触发此提醒。')
    url = automation_url(job)
    plain = lambda value: {'type': 'plain_text', 'text': value, 'emoji': True}
    return {
        'text': f'{title}｜{name}\n{rules} · {item["count"]} 次\n{stamp} · {profile}',
        'blocks': [
            {'type': 'header', 'text': plain(title)},
            {'type': 'section', 'text': plain(name + '\n' + summary)},
            {'type': 'section', 'fields': [plain('拦截规则\n' + rules),
                                           plain('次数 · 工具\n' + str(item['count']) + ' · ' + tools),
                                           plain('环境\n' + profile.capitalize()),
                                           plain('首次拦截\n' + stamp)]},
            {'type': 'actions', 'elements': [{'type': 'button',
                'text': plain('查看运行记录 ↗'), 'url': url,
                'action_id': LINK_ACTION_ID}]},
            {'type': 'context', 'elements': [plain('独立检查器 · 任务 ID ' + job)]},
        ],
    }


def job_names(profile):
    db = sqlite3.connect(Path(profile['database']).as_uri() + '?mode=ro', uri=True, timeout=10)
    try:
        return dict(db.execute('SELECT job_id, name FROM cron_jobs'))
    finally:
        db.close()


def save(path, value):
    temp = path.with_suffix('.tmp')
    with open(temp, 'w', encoding='utf-8') as stream:
        os.chmod(temp, 0o600)
        json.dump(value, stream)
        stream.flush()
        os.fsync(stream.fileno())
    os.replace(temp, path)
    directory = os.open(path.parent, os.O_RDONLY)
    try:
        os.fsync(directory)
    finally:
        os.close(directory)


def collect(profile, since):
    # Do not create missing databases, mutate runtime state, or read transcripts.
    db = sqlite3.connect(Path(profile['database']).as_uri() + '?mode=ro', uri=True,
                         timeout=10)
    try:
        return list(db.execute('''SELECT r.receipt_id, r.job_id, r.status,
            r.finished_at_ms, COALESCE(j.name, r.job_id), r.started_at_ms
            FROM cron_run_receipts r LEFT JOIN cron_jobs j
            ON r.store_key=j.store_key AND r.job_id=j.job_id
            WHERE r.finished_at_ms >= ?
            ORDER BY r.finished_at_ms, r.receipt_id''', (since,)))
    finally:
        db.close()


def native_notice(config, job, started, finished):
    """Check only this bot's Slack receipt around completion. Never persist history."""
    token = json.loads(Path(config['credentialsFile']).read_text())['slackBotToken']

    def get(method, **params):
        request = urllib.request.Request('https://slack.com/api/' + method + '?' + urllib.parse.urlencode(params),
                                         headers={'Authorization': 'Bearer ' + token})
        with urllib.request.urlopen(request, timeout=4) as response:
            result = json.load(response)
        if not result.get('ok'):
            raise RuntimeError('Slack lookup unavailable')
        return result

    user = get('auth.test')['user_id']
    history = get('conversations.history', channel=config['channelId'], limit=30,
                  oldest=str((finished - 1000) / 1000), latest=str((finished + 15000) / 1000))
    return any(matches_native(message, user, job, started) for message in history['messages'])


def matches_native(message, user, job, started):
    text = message.get('text', '')
    if not user or message.get('user') != user or message.get('edited') or not JOB_ID.fullmatch(job):
        return False
    if '定时任务失败' not in text or '来源：Cron 调度器' not in text:
        return False
    if '<' + automation_url(job, started).replace('&', '&amp;') + '|' in text or '<' + automation_url(job, started) + '|' in text:
        return True
    # Older messages link only the job. Require its Los Angeles start minute too.
    local = datetime.datetime.fromtimestamp(started / 1000, ZoneInfo('America/Los_Angeles'))
    stamp = local.strftime('%m/%d') + ' GMT' + str(int(local.utcoffset().total_seconds() / 3600)) + local.strftime(' %H:%M')
    return '<' + automation_url(job) + '|' in text and '开始时间：' + stamp in text.splitlines()


def advance(state, profile, rows, *, now=None, confirmed=None):
    cursor = state['cursors'][profile]
    for receipt, job, status, finished, name, *rest in rows:
        started = rest[0] if rest else None
        position = [finished, receipt]
        if position <= cursor:
            continue
        key = profile + ':' + job
        incident = state['incidents'].get(key)
        kind = None
        if status in ('error', 'interrupted') and not incident:
            delivered = False
            if status == 'error' and started and confirmed and JOB_ID.fullmatch(job):
                # Leave the cursor before asynchronous native delivery until the next scan.
                if now is not None and 0 <= now - finished < 15000:
                    break
                try:
                    delivered = confirmed(job, started, finished)
                except Exception as error:
                    print('native alert lookup failed:', type(error).__name__, flush=True)
            state['incidents'][key] = {'receipt': receipt, 'since': finished}
            if not delivered:
                kind = 'FAILED'
        elif status == 'ok' and incident:
            del state['incidents'][key]
            kind = 'RECOVERED'
        if kind:
            # No prompts, output, raw error text, identity, or credentials leave host.
            event_id = str(uuid.uuid5(uuid.NAMESPACE_URL,
                           'nori-cron-monitor:' + profile + ':' + receipt + ':' + kind))
            state['outbox'].append({'id': event_id,
                **format_notice(profile, job, name, kind, finished, started)})
        cursor = position
        state['cursors'][profile] = cursor


def send(config, item):
    token = json.loads(Path(config['credentialsFile']).read_text())['slackBotToken']
    payload = {'channel': config['channelId'], 'text': item['text'],
               'client_msg_id': item['id'], 'mrkdwn': False,
               'unfurl_links': False, 'unfurl_media': False}
    if item.get('blocks'):
        payload['blocks'] = item['blocks']
    request = urllib.request.Request('https://slack.com/api/chat.postMessage',
        data=json.dumps(payload).encode(), headers={
            'Authorization': 'Bearer ' + token, 'Content-Type': 'application/json'})
    with urllib.request.urlopen(request, timeout=20) as response:
        result = json.load(response)
    if not result.get('ok'):
        # Slack error codes are safe; never print request/response bodies.
        raise RuntimeError('Slack delivery rejected: ' + str(result.get('error', 'unknown')))
    return result['ts']


def flush(config, state, path, sender=send):
    while state['outbox']:
        item = state['outbox'][0]
        receipt = sender(config, item)
        state['lastDelivery'] = {'id': item['id'], 'slackTs': receipt}
        state['outbox'].pop(0)
        save(path, state)
        print('notification delivered', item['id'], receipt, flush=True)


# This timer is outside OpenClaw. Its exit status alone can be "success" for a
# skipped attempt, so check both the separate allowance and the committed sample.
GROWTH_LEDGER = Path('/var/lib/nori-cmo-growth/budget.sqlite')
GROWTH_DATABASE = Path('/var/lib/nori-cmo/editorial.sqlite')


def growth_problem(day):
    if not GROWTH_LEDGER.exists():
        return '没有采集记录。请检查增长定时器和服务。'
    with closing(sqlite3.connect(GROWTH_LEDGER.as_uri() + '?mode=ro', uri=True, timeout=2)) as ledger:
        if ledger.execute("SELECT 1 FROM attempts WHERE state='blocked' AND day<=? LIMIT 1", (day,)).fetchone():
            return '采集已暂停。请检查增长服务日志、API Direct 免费额度和账号绑定，核实原因后再恢复。'
        if not ledger.execute("SELECT 1 FROM attempts WHERE day=? AND state='ok'", (day,)).fetchone():
            return '没有成功记录。请检查增长定时器和服务。'
    with closing(sqlite3.connect(GROWTH_DATABASE.as_uri() + '?mode=ro', uri=True, timeout=2)) as db:
        if not db.execute("""SELECT 1 FROM account_growth g JOIN settings s ON g.accountId=s.accountId
                             WHERE s.singleton=1 AND g.day=? AND typeof(g.followers)='integer'
                             AND g.followers>=0""", (day,)).fetchone():
            return '没有找到当天的粉丝数。请检查本地统计记录。'
    return None


def advance_growth(state, first_day, now):
    zone = ZoneInfo('America/Los_Angeles')
    local = datetime.datetime.fromtimestamp(now / 1000, zone)
    # Allow the full 30-second service timeout and scheduling jitter.
    due = local.date() - datetime.timedelta(days=int((local.hour, local.minute) < (11, 22)))
    # Resume in date order after downtime. One day per scan bounds the work.
    expected = datetime.date.fromisoformat(first_day)
    if state.get('growthCheckedDay'):
        expected = max(expected, datetime.date.fromisoformat(state['growthCheckedDay']) + datetime.timedelta(days=1))
    if expected > due:
        return
    day = expected.isoformat()
    key = 'systemd:nori-cmo-growth'
    incident = state['incidents'].get(key)
    try:
        problem = growth_problem(day)
    except (OSError, sqlite3.Error):
        # A transient database error must not advance the checkpoint.
        problem = '暂时无法核实采集结果。请检查本地记录，监控会继续核实。'
    else:
        state['growthCheckedDay'] = day
    if bool(incident) == bool(problem):
        return
    if problem:
        state['incidents'][key] = {'since': now, 'day': day}
        title = '🔴 X 增长采集失败或未确认'
    else:
        del state['incidents'][key]
        title = '🟢 X 增长数据已恢复'
    stamp = datetime.datetime.combine(expected, datetime.time(11, 20), zone).strftime('%Y-%m-%d %H:%M %Z')
    summary = problem or '已核实当天的账号统计，无需操作。'
    event_id = str(uuid.uuid5(uuid.NAMESPACE_URL, key + ':' + day + ':' + title))
    state['outbox'].append({'id': event_id, 'text': f'{title} · {stamp}\n{summary}'})


def monitor_growth(config, directory, now, sender=send):
    # Independent state keeps a gateway DB outage or an unrelated undeliverable
    # notification from suppressing this alert. Reuse the monitor lock and route.
    path = directory / 'growth.json'
    state = json.loads(path.read_text()) if path.exists() else {'incidents': {}, 'outbox': []}
    before = state.get('growthCheckedDay')
    advance_growth(state, config['growthFirstDay'], now)
    if state['outbox'] or state.get('growthCheckedDay') != before:
        save(path, state)
        flush(config, state, path, sender)


def run(config):
    directory = Path(config['stateDirectory'])
    directory.mkdir(mode=0o700, parents=True, exist_ok=True)
    with open(directory / 'lock', 'a') as lock:
        fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        path = directory / 'state.json'
        if path.exists():
            state = json.loads(path.read_text())
        else:
            state = {'version': 1, 'cursors': {}, 'incidents': {}, 'outbox': []}
        # Initial baseline intentionally does not re-alert old resolved history.
        now = int(time.time() * 1000)
        if config.get('growthFirstDay'):
            try:
                monitor_growth(config, directory, now)
            except Exception as error:
                print('growth monitor failed:', type(error).__name__, flush=True)
        # Leave time for journal collection and outbox delivery under the systemd timeout.
        deadline = time.monotonic() + 10

        def confirmed(*args):
            return time.monotonic() < deadline and native_notice(config, *args)

        for profile in config['profiles']:
            name = profile['name']
            if name not in state['cursors']:
                state['cursors'][name] = [now, '']
            advance(state, name, collect(profile, state['cursors'][name][0]), now=now,
                    confirmed=confirmed if name == 'slack' else None)
        journal = config.get('blockJournal')
        if journal:
            # A journal failure must not stop receipt alerts; it is reported by type only.
            try:
                profile = next(p for p in config['profiles'] if p['name'] == journal['profile'])
                state.setdefault('journal', {'cursor': '', 'sinceMs': now})
                advance_blocks(state, profile['name'], read_journal(journal['unit'], state['journal']),
                               job_names(profile))
            except Exception as error:
                print('block journal scan failed:', type(error).__name__, flush=True)
                # A vacuumed journal invalidates the cursor; resume from shortly before now.
                state['journal'] = {'cursor': '', 'sinceMs': now - 5 * 60 * 1000}
        state['lastScanAtMs'] = now
        save(path, state)
        flush(config, state, path)
        print('scan complete; open incidents:', len(state['incidents']), flush=True)


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('--config', default='/etc/nori-cron-monitor.json')
    args = parser.parse_args()
    try:
        run(json.loads(Path(args.config).read_text()))
    except Exception as error:
        # Exception types diagnose failures without leaking private paths or values.
        print('cron monitor failed:', type(error).__name__, flush=True)
        raise SystemExit(1)
