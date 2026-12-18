import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir, userInfo } from 'node:os';
import { join } from 'node:path';
import { CmoError, digitalId, requireValue } from '../plugins/rein-cmo/state.mjs';

const LIMIT_BYTES = 512 * 1024;
const VERSION = '0.9.0';
const runtimeEnv = ['LANG', 'LC_ALL', 'LC_CTYPE', 'DISPLAY', 'WAYLAND_DISPLAY',
  'DBUS_SESSION_BUS_ADDRESS', 'XDG_RUNTIME_DIR', 'XAUTHORITY'];

function run(executable, args, { cwd, env, signal, timeoutMs }) {
  if (signal.aborted) throw new CmoError('cancelled');
  return new Promise((resolve, reject) => {
    const child = spawn(executable, args, {
      cwd, env, detached: true, stdio: ['ignore', 'pipe', 'pipe'],
    });
    const chunks = [];
    let bytes = 0;
    let errorCode;
    function stop(code) {
      errorCode ??= code;
      if (!child.pid) return;
      try {
        process.kill(-child.pid, 'SIGKILL');
      } catch (error) {
        if (error.code !== 'ESRCH') child.kill('SIGKILL');
      }
    }
    function count(chunk) {
      bytes += chunk.length;
      if (bytes > LIMIT_BYTES) stop('twitter_output_limit');
      return !errorCode;
    }
    const timer = setTimeout(() => stop('twitter_timeout'), timeoutMs);
    const cancel = () => stop('cancelled');
    signal.addEventListener('abort', cancel, { once: true });
    child.stdout.on('data', chunk => {
      if (count(chunk)) chunks.push(chunk);
    });
    child.stderr.on('data', count);
    child.on('error', () => { errorCode ??= 'twitter_unavailable'; });
    child.on('close', (status, childSignal) => {
      clearTimeout(timer);
      signal.removeEventListener('abort', cancel);
      if (errorCode || childSignal) {
        reject(new CmoError(errorCode ?? 'twitter_interrupted'));
      } else {
        resolve({ status, stdout: Buffer.concat(chunks).toString('utf8') });
      }
    });
  });
}

function providerError(error) {
  // The pinned CLI returns generic api_error for some account restrictions and code 88.
  const message = typeof error?.message === 'string' ? error.message : '';
  if (error?.code === 'rate_limited' || /\brate[\s-]+limit\b|\brate[\s-]+limited\b/i.test(message)) {
    return 'rate_limited';
  }
  if (/\baccount\b.{0,50}\b(?:locked|suspended|restricted)\b|\b(?:verify your identity|login challenge|unusual activity)\b/i.test(message)) {
    return 'account_warning';
  }
  if (error?.code === 'not_authenticated') return 'authentication_failed';
  if (error?.code === 'not_found') return 'post_not_found';
  return 'twitter_request_failed';
}

function envelope({ status, stdout }) {
  let parsed;
  try { parsed = JSON.parse(stdout); } catch { throw new CmoError('twitter_invalid_output'); }
  requireValue(parsed?.schema_version === '1', 'twitter_invalid_output');
  if (parsed.ok === false) throw new CmoError(providerError(parsed.error));
  requireValue(status === 0 && parsed.ok === true && parsed.data != null, 'twitter_invalid_output');
  return parsed;
}

export function createTwitterCli({ executable, browserDir, profile, signal = new AbortController().signal, timeoutMs = 45_000 }) {
  const cwd = mkdtempSync(join(tmpdir(), 'nori-cmo-twitter-'));
  const { homedir, username } = userInfo();
  const env = {
    ...Object.fromEntries(runtimeEnv.filter(key => process.env[key]).map(key => [key, process.env[key]])),
    TMPDIR: cwd, PATH: '/usr/bin:/bin', HOME: homedir, USER: username, LOGNAME: username, PYTHONUTF8: '1',
    TWITTER_BROWSER: 'custom-chromium', TWITTER_CHROMIUM_USER_DATA_DIR: browserDir, TWITTER_CHROME_PROFILE: profile,
  };
  const options = { cwd, env, signal, timeoutMs };
  try {
    writeFileSync(join(cwd, 'config.yaml'), 'rateLimit:\n  maxRetries: 0\n  maxCount: 10\n', { mode: 0o600 });
  } catch (error) {
    rmSync(cwd, { recursive: true, force: true });
    throw error;
  }
  const request = async args => envelope(await run(executable, args, options));
  return {
    close: () => rmSync(cwd, { recursive: true, force: true }),
    async checkVersion() {
      const { status, stdout } = await run(executable, ['--version'], options);
      requireValue(status === 0 && stdout.trim() === `twitter, version ${VERSION}`, 'twitter_version_mismatch');
    },
    async identify() {
      const { data } = await request(['whoami', '--json']);
      return digitalId(data.user?.id, 'account ID');
    },
    async search(query, since) {
      const { data } = await request(['search', '--json', '--product', 'Latest', '--max', '10',
        ...(since ? ['--since', since] : []), '--', query]);
      requireValue(Array.isArray(data) && data.length <= 10, 'twitter_invalid_output');
      return { schema_version: '1', ok: true, data };
    },
    async tweet(postId) {
      const { data } = await request(['tweet', '--json', '--max', '1', '--', postId]);
      requireValue(Array.isArray(data) && data.length === 1
        && data[0]?.id === postId && typeof data[0].text === 'string' && data[0].isRetweet === false,
      'receipt_mismatch');
      digitalId(data[0].author?.id, 'author ID');
      if (data[0].inReplyToStatusId != null) digitalId(data[0].inReplyToStatusId, 'parent post ID');
      return data[0];
    },
    async send({ body, parentPostId, image }) {
      const command = parentPostId ? 'reply' : 'post';
      const args = [command, '--json'];
      if (image) {
        const path = join(cwd, image.mimeType === 'image/png' ? 'approved.png' : 'approved.jpg');
        writeFileSync(path, image.buffer, { mode: 0o600 });
        args.push('--image', path);
      }
      const { data } = await request([...args, '--', ...(parentPostId ? [parentPostId] : []), body]);
      requireValue(data.success === true && data.action === command &&
        (!parentPostId || data.replyTo === parentPostId), 'twitter_invalid_output');
      return { status: 'accepted', postId: digitalId(data.id, 'post ID') };
    },
  };
}
