"""Fixed non-X reads. Reserve each page durably before network I/O."""
import datetime as dt
import http.client
import json
import os
from pathlib import Path
import re
import sqlite3
import sys
from urllib.parse import urlencode, urlsplit
from zoneinfo import ZoneInfo

LA = ZoneInfo('America/Los_Angeles')
UTC = dt.timezone.utc
STATE = Path('/var/lib/nori-cmo-video')
DB = '/var/lib/nori-cmo/editorial.sqlite'
# Endpoint, hard monthly cap including failed attempts. No paid add-ons.
LIMITS = {'news/articles': 32, 'reddit/posts': 32, 'youtube/posts': 42,
          'substack/posts': 20, 'linkedin/posts': 20, 'youtube/video': 40,
          'youtube/comments': 20, 'youtube/channel': 32}
SUBJECTS = ('AI agent safety', 'AI governance', 'open source AI safety',
            'human AI collaboration', 'AI alignment', 'AI labor automation',
            'AI agent evaluation', 'AI agent permissions')
WINDOWS = (24, 72, 168, 336)


def research(day):
    i = day.toordinal()
    topic = SUBJECTS[i % len(SUBJECTS)]
    yield 'news/articles', dict(query=topic, time_published='7d', limit=10)
    yield 'reddit/posts', dict(query=topic, sort_by='most_commented', posted_ago='7d', page=1)
    yield 'youtube/posts', dict(query=topic, upload_date='this_week', pages=1)
    if day.weekday() in (0, 4):
        for q in (topic, SUBJECTS[(i + 3) % len(SUBJECTS)]):
            yield 'substack/posts', dict(query=q, page=1)
            yield 'linkedin/posts', dict(query=q, page=1)
        yield 'youtube/posts', dict(query='AI safety interview', upload_date='this_month', pages=1)


class Failure(Exception):
    """Only internal codes can be logged."""


def request(endpoint, params, key):
    conn = http.client.HTTPSConnection('apidirect.io', timeout=12)
    try:
        conn.request('GET', '/v1/' + endpoint + '?' + urlencode(params),
                     headers={'X-API-Key': key, 'Accept': 'application/json'})
        response = conn.getresponse()
        if response.status != 200:
            raise Failure(f'http_{response.status:d}')
        raw = response.read(2_000_001)
        if len(raw) > 2_000_000:
            raise Failure('oversize')
        return json.loads(raw)
    finally:
        conn.close()


def clean(text, length=135):
    if not isinstance(text, str):
        return ''
    return ' '.join(re.sub(r'https?://\S+|[<>@]', ' ', text).split())[:length]


def number(value):
    return value if type(value) is int and 0 <= value < 2**53 else None


def project(endpoint, params, data):
    if not isinstance(data, dict) or data.get('error') or data.get('errors') or data.get('success', True) is not True:
        raise Failure('provider_error')
    if endpoint == 'youtube/video':
        item = data['video']
        if item['video_id'] != params['url']:
            raise Failure('wrong_video')
        channel = item.get('channel_id')
        if not isinstance(channel, str) or not re.fullmatch(r'UC[\w-]{22}', channel, re.ASCII):
            raise Failure('bad_channel')
        return dict(views=number(item.get('views')), channel=channel,
                    publishedUTC=clean(item.get('date'), 32))
    if endpoint == 'youtube/channel':
        item = data['channel']
        if item['channel_id'] != params['id']:
            raise Failure('wrong_channel')
        count = item.get('subscriber_count')
        return dict(channel=params['id'], subscribers=count if isinstance(count, str)
                    and re.fullmatch(r'[0-9.,]+[KMB]?', count) else None)
    if endpoint == 'youtube/comments':
        items = data['comments']
        if not isinstance(items, list):
            raise Failure('bad_comments')
        return [clean(c.get('text')) for c in items if c.get('video_id') == params['url'] and c.get('text')][:4]
    items = data['articles' if endpoint == 'news/articles' else 'posts']
    if not isinstance(items, list):
        raise Failure('bad_results')
    results = []
    for item in items:
        url = item.get('url')
        title = clean(item.get('snippet') if endpoint == 'linkedin/posts' else item.get('title'))
        if not title or not isinstance(url, str) or not re.fullmatch(r'https://[^\s<>|\\]{3,300}', url):
            continue
        host = urlsplit(url).hostname
        if not host or re.search(r'(^|\.)(x\.com|twitter\.com|t\.co)$', host.rstrip('.')):
            continue
        result = dict(title=title, url=url, date=clean(item.get('date') or item.get('published_datetime_utc'), 32))
        if endpoint == 'youtube/posts':
            result['views'] = number(item.get('views'))
            result['duration'] = clean(item.get('video_length'), 16)
        results.append(result)
        if len(results) == 3:
            break
    return results


def reserve(db, endpoint, slot, at):
    with db:
        db.execute('BEGIN IMMEDIATE')
        count = db.execute('SELECT count(*) FROM reads WHERE endpoint=? AND month=?',
                           (endpoint, at.strftime('%Y-%m'))).fetchone()[0]
        if count >= LIMITS[endpoint]:
            return False
        return db.execute('INSERT OR IGNORE INTO reads VALUES(?,?,?,?,NULL,?)',
                          (endpoint, slot, at.strftime('%Y-%m'), int(at.timestamp()), 'interrupted')).rowcount == 1


def collect(db, budget, now, get, commissioning_day=None):
    budget.execute('''CREATE TABLE IF NOT EXISTS reads(endpoint TEXT, slot TEXT, month TEXT,
                      stamp INTEGER, result TEXT, status TEXT, PRIMARY KEY(endpoint,slot)) STRICT''')
    db.execute('''CREATE TABLE IF NOT EXISTS video_digest(singleton INTEGER PRIMARY KEY, stamp INTEGER, body TEXT) STRICT''')
    local = now.astimezone(LA)
    day = local.date()
    stamp = int(now.timestamp())
    # A current window only. Never label a late read as an earlier snapshot.
    tasks = []
    if db.execute("SELECT 1 FROM sqlite_master WHERE type='table' AND name='video_releases'").fetchone():
        for video, start in db.execute('SELECT video,start FROM video_releases WHERE start BETWEEN ? AND ? ORDER BY start DESC LIMIT 12',
                                       (stamp - 338*3600, stamp)):
            if not re.fullmatch('[A-Za-z0-9_-]{11}', video):
                continue
            for hours in WINDOWS:
                if hours*3600 <= stamp-start < (hours+2)*3600:
                    slot = f'{video}:{hours}'
                    tasks.append(('youtube/video', slot, dict(url=video)))
                    if hours in (72, 168):
                        tasks.append(('youtube/comments', slot, dict(url=video, pages=1)))
    if (local.hour, local.minute) >= (7, 10) or commissioning_day == day.isoformat():
        channel = budget.execute("SELECT result FROM reads WHERE endpoint='youtube/video' AND result IS NOT NULL AND stamp>=? ORDER BY stamp DESC LIMIT 1",
                                 (stamp-30*86400,)).fetchone()
        if channel:
            tasks.append(('youtube/channel', day.isoformat(), dict(id=json.loads(channel[0])['channel'])))
        for endpoint, params in research(day):
            tasks.append((endpoint, day.isoformat() + ':' + params['query'], params))
    used = failures = 0
    for endpoint, slot, params in tasks:
        if not reserve(budget, endpoint, slot, now.astimezone(UTC)):
            continue
        used += 1
        result = None
        try:
            result = json.dumps(project(endpoint, params, get(endpoint, params)), ensure_ascii=False)
            status = 'ok'
        except Failure as error:
            status = str(error)
        except (OSError, http.client.HTTPException, ValueError, TypeError, KeyError, AttributeError, RecursionError):
            status = 'unavailable'
        with budget:
            budget.execute('UPDATE reads SET result=?,status=? WHERE endpoint=? AND slot=?', (result, status, endpoint, slot))
        if status != 'ok':
            failures += 1
            print(endpoint, status, file=sys.stderr)
            if status in ('http_401', 'http_402', 'http_403', 'http_429'):
                break
    with budget:
        budget.execute('UPDATE reads SET result=NULL WHERE stamp<? AND result IS NOT NULL', (stamp-31*86400,))
    rows = budget.execute('SELECT endpoint,slot,stamp,result,status FROM reads WHERE stamp>=? ORDER BY stamp DESC',
                          (stamp - 15*86400,))
    digest = {'sources': [], 'samples': [], 'gaps': []}
    seen = set()
    for endpoint, slot, ts, payload, status in rows:
        if status != 'ok':
            if stamp-ts < 86400:
                digest['gaps'].append([endpoint, status])
            continue
        value = json.loads(payload)
        if endpoint in ('youtube/video', 'youtube/comments', 'youtube/channel'):
            digest['samples'].append([endpoint, slot, ts, value])
        elif stamp-ts < 4*86400:
            for item in value:
                if item['url'] not in seen and sum(s[0] == endpoint for s in digest['sources']) < 4:
                    digest['sources'].append([endpoint, slot, item])
                    seen.add(item['url'])
    with db:
        db.execute('INSERT OR REPLACE INTO video_digest VALUES (1,?,?)', (stamp, json.dumps(digest, ensure_ascii=False)))
    print(f'video: {used} attempts, {failures} failures')
    return failures


def main():
    if os.environ.get('STATE_DIRECTORY') != str(STATE) or not os.environ.get('INVOCATION_ID') or len(sys.argv) != 1:
        return 2
    key = (Path(os.environ['CREDENTIALS_DIRECTORY']) / 'api-direct-key').read_text('ascii').strip()
    if not key or not key.isprintable() or ' ' in key:
        return 2
    db = sqlite3.connect(f'file:{DB}?mode=rw', uri=True)
    budget = sqlite3.connect(STATE / 'budget.sqlite')
    try:
        return int(bool(collect(db, budget, dt.datetime.now(UTC), lambda ep, params: request(ep, params, key),
                                os.environ.get('NORI_VIDEO_COMMISSION_DAY'))))
    finally:
        db.close()
        budget.close()


if __name__ == '__main__':
    try:
        sys.exit(main())
    except Exception:
        sys.exit('video: local_error')
