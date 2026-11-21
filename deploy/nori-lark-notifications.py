#!/usr/bin/env python3
"""Deliver published AI News, deployment reports, and automation alerts to Lark."""
import argparse
from collections import Counter
import fcntl
import hashlib
import json
import os
from pathlib import Path
import re
import shlex
import time
from urllib.parse import urlencode
from urllib.request import Request, urlopen
import uuid

LARK = 'https://open.larksuite.com/open-apis'
ROLES = {'ai-news': 'community', 'nori-alerts': 'internal', 'nori-deployment': 'internal'}
NEWS_ID = re.compile(r'(daily|weekly)-\d{4}-\d{2}-\d{2}')
DIGEST = re.compile(r'Nori 每日 AI 用量 · \d{4}-\d{2}-\d{2} \(America/Los_Angeles\)')
CRON = re.compile(r'\*?:(red_circle|large_green_circle): 定时任务(失败|已恢复)(?:\*?$|｜)')
AXIOM = re.compile(r'(Triggered|Resolved): Nori · (High error rate|Repeated failures|High p95 latency)\b')
SLACK_LINK = re.compile(r'<(https://[^>|]+)(?:\|([^>]+))?>')


def read(path):
    with os.fdopen(os.open(path, os.O_RDONLY | os.O_NOFOLLOW), 'r') as source:
        return json.load(source)


def save(path, value):
    temporary = path.with_suffix('.tmp')
    with temporary.open('w') as handle:
        json.dump(value, handle, ensure_ascii=False)
        handle.flush()
        os.fsync(handle.fileno())
    os.replace(temporary, path)
    directory = os.open(path.parent, os.O_RDONLY | os.O_DIRECTORY)
    try:
        os.fsync(directory)
    finally:
        os.close(directory)


def request(url, token=None, body=None):
    headers = {'Content-Type': 'application/json'}
    if token:
        headers['Authorization'] = 'Bearer ' + token
    data = json.dumps(body).encode() if body is not None else None
    with urlopen(Request(url, data, headers), timeout=15) as response:
        return json.load(response)


def validate_config(config):
    if set(config['groups']) != set(ROLES) or set(config['apps']) != set(ROLES.values()):
        raise ValueError('incomplete destinations')
    groups = list(config['groups'].values())
    apps = list(config['apps'].values())
    if len(set(groups)) != 3 or any(not re.fullmatch(r'oc_[a-f0-9]{32}', group) for group in groups):
        raise ValueError('invalid or overlapping Lark groups')
    if len(set(apps)) != 2 or any(not re.fullmatch(r'cli_[a-f0-9]+', app) for app in apps):
        raise ValueError('invalid or overlapping Lark apps')


class Lark:
    def __init__(self, config):
        self.config = config
        self.tokens = {}

    def token(self, role):
        if role not in self.tokens:
            key = 'LARK_' + role.upper() + '_APP_SECRET'
            lines = Path(self.config['larkEnvironmentFile']).read_text().splitlines()
            values = [shlex.split(line.split('=', 1)[1], comments=True)
                      for line in lines if line.startswith(key + '=')]
            if len(values) != 1 or len(values[0]) != 1 or not values[0][0]:
                raise ValueError('missing Lark app secret')
            response = request(LARK + '/auth/v3/tenant_access_token/internal', body={
                'app_id': self.config['apps'][role], 'app_secret': values[0][0]})
            if response.get('code') != 0:
                raise RuntimeError('Lark authentication rejected')
            self.tokens[role] = response['tenant_access_token']
        return self.tokens[role]

    def send(self, feed, event_id, text, ledger, state_path):
        group = self.config['groups'][feed]
        key = feed + ':' + event_id
        fingerprint = hashlib.sha256((group + '\n' + text).encode()).hexdigest()
        old = ledger.get(key)
        was_attempted = old is not None
        if old and old['fingerprint'] != fingerprint:
            raise ValueError('message changed after delivery intent')
        if old and old.get('messageId'):
            return old['messageId']
        token = self.token(ROLES[feed])
        if old and time.time() - old['attemptedAt'] >= 45 * 60:
            raise RuntimeError('unconfirmed Lark delivery outside duplicate protection window')
        if not old:
            old = ledger[key] = {'fingerprint': fingerprint, 'attemptedAt': time.time()}
            save(state_path, ledger)
        dedup_key = str(uuid.uuid5(uuid.NAMESPACE_URL, 'rein-lark:' + group + ':' + key))
        response = request(LARK + '/im/v1/messages?receive_id_type=chat_id', token, {
            'receive_id': group, 'msg_type': 'text', 'content': json.dumps({'text': text}),
            'uuid': dedup_key})
        if response.get('code') != 0:
            # Keep the original intent if this is a retry of a possibly accepted request.
            if not was_attempted and isinstance(response.get('code'), int):
                del ledger[key]
                save(state_path, ledger)
            raise RuntimeError('Lark send rejected with code ' + str(response.get('code')))
        data = response.get('data', {})
        message_id = data.get('message_id', '')
        if data.get('chat_id') != group or not message_id.startswith('om_'):
            raise RuntimeError('Lark receipt did not confirm the destination')
        old['messageId'] = message_id
        save(state_path, ledger)
        print(feed, event_id, message_id, flush=True)
        return message_id


def news_messages(config):
    for path in sorted(Path(config['newsDeliveryDirectory']).glob('*.json')):
        if not NEWS_ID.fullmatch(path.stem) or path.stat().st_mtime < config['startTime']:
            continue
        result = read(path)
        if result.get('schemaVersion') != 2 or result.get('kind') != 'bilingual':
            continue
        binding = result['binding']
        fingerprint = hashlib.sha256(json.dumps(binding, ensure_ascii=False, sort_keys=True).encode()).hexdigest()
        messages = binding['messages']
        if result['fingerprint'] != fingerprint or messages.get('editionId') != path.stem:
            raise ValueError('AI News delivery ledger failed integrity check')
        languages, chunks = messages['languages'], messages['discord']
        if len(languages) != len(chunks) or set(languages) != {'en', 'zh'}:
            raise ValueError('AI News edition is not bilingual')
        expected = {(platform, language, index) for platform in ('slack', 'discord')
                    for language, count in Counter(languages).items() for index in range(count)}
        entries = [result['chunks'].get(f'{platform}:{language}:{index}', {})
                   for platform, language, index in expected]
        if not all(entry.get('status') == 'sent' and entry.get('receipt', {}).get('messageId') for entry in entries):
            continue
        for index, chunk in enumerate(chunks):
            yield f'{path.stem}:{index}', chunk


def deployment_text(payload):
    repo = 'https://github.com/' + payload['repository']
    revision = payload['revision']
    lines = [
        '✅ Nori deployment successful',
        'Deployed at: ' + payload['deployedAt'],
        'Revision: ' + repo + '/commit/' + revision,
        'Changes: ' + repo + '/compare/' + payload['previousRevision'] + '...' + revision,
    ]
    for pr in payload['pullRequests'][:30]:
        lines.append(f'• PR #{pr["number"]} — {pr["title"]} ({repo}/pull/{pr["number"]})')
    if not payload['pullRequests']:
        lines.extend('• ' + commit['subject'] for commit in payload['commits'][:20])
    lines.append('Deployment ID: ' + payload['deploymentId'])
    return '\n'.join(lines)


def deployment_messages(config):
    for path in sorted(Path(config['reportedDirectory']).glob('*.json')):
        if path.stat().st_mtime < config['startTime']:
            continue
        result = read(path)
        payload = result['payload']
        if (result.get('slackTs') and payload['deploymentId'] == path.stem
                and payload['repository'] == config['deploymentRepository']
                and payload['channelId'] == config['deploymentSlackChannel']):
            yield path.stem, deployment_text(payload)


def automation_alert(message, slack):
    if message.get('type') != 'message' or message.get('thread_ts'):
        return None
    text = message.get('text', '')
    if not text:
        return None
    headline = text.splitlines()[0]
    bot = message.get('bot_id')
    is_nori = bot == slack['noriBot'] and (CRON.match(headline) or DIGEST.fullmatch(headline))
    is_axiom = bot == slack['axiomBot'] and AXIOM.match(headline)
    if not (is_nori or is_axiom):
        return None
    return SLACK_LINK.sub(lambda match: (match[2] + ': ' if match[2] else '') + match[1], text)


def alert_messages(config, oldest):
    slack = config['alertsSlack']
    token = read(slack['credentialsFile'])['slackBotToken']
    params = {'channel': slack['channel'], 'oldest': oldest, 'limit': 100}
    messages = []
    while True:
        response = request('https://slack.com/api/conversations.history?' + urlencode(params), token)
        if not response.get('ok'):
            raise RuntimeError('Slack history unavailable: ' + str(response.get('error')))
        messages.extend(response['messages'])
        cursor = response.get('response_metadata', {}).get('next_cursor')
        if not cursor:
            if response.get('has_more'):
                raise RuntimeError('Slack history pagination incomplete')
            break
        params['cursor'] = cursor
    for message in sorted(messages, key=lambda item: item['ts']):
        text = automation_alert(message, slack)
        yield message['ts'], text


def run(config, directory):
    validate_config(config)
    directory.mkdir(mode=0o700, parents=True, exist_ok=True)
    with (directory / 'lock').open('a') as lock:
        fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        path = directory / 'receipts.json'
        ledger = read(path) if path.exists() else {}
        cursor = directory / 'slack-cursor.json'
        lark = Lark(config)
        failed = False
        sources = {
            'ai-news': lambda: news_messages(config),
            'nori-deployment': lambda: deployment_messages(config),
            'nori-alerts': lambda: alert_messages(config, read(cursor) if cursor.exists() else config['startTime']),
        }
        for feed, load in sources.items():
            try:
                for event_id, text in load():
                    if text:
                        lark.send(feed, event_id, text, ledger, path)
                    if feed == 'nori-alerts':
                        save(cursor, event_id)
            except (OSError, KeyError, ValueError, RuntimeError) as error:
                print(feed, 'delivery pending:', type(error).__name__, flush=True)
                failed = True
        return not failed


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--config', default='/etc/nori-lark-notifications.json')
    parser.add_argument('--state-directory', type=Path, default=Path('/var/lib/nori-lark-notifications'))
    args = parser.parse_args()
    raise SystemExit(0 if run(read(args.config), args.state_directory) else 1)
