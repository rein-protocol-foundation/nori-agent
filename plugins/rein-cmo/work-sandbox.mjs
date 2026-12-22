import { spawn } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createInterface } from 'node:readline';
import { once } from 'node:events';

const runner = fileURLToPath(new URL('./sandbox-runner.mjs', import.meta.url));
const adapter = '/opt/nori-acp-pilot';
const cli = '/opt/nori-codex-candidate-0.170.0';

export function sandboxArgs(acp) {
  return ['--user', '--quiet', '--scope', '-p', 'MemoryMax=768M', '-p', 'TasksMax=96',
    '-p', 'RuntimeMaxSec=130', '/usr/bin/prlimit', '--as=4294967296', '--cpu=45', '--nofile=256', '--fsize=8388608', '--core=0', '--',
    '/usr/bin/bwrap', '--die-with-parent', '--new-session', '--unshare-all', '--unshare-user',
    '--disable-userns', '--cap-drop', 'ALL', '--clearenv', '--setenv', 'PATH', '/usr/bin:/bin',
    '--setenv', 'HOME', '/tmp', '--ro-bind', '/usr/bin', '/usr/bin', '--ro-bind', '/usr/lib', '/usr/lib',
    '--ro-bind', '/usr/lib64', '/usr/lib64', '--symlink', 'usr/bin', '/bin', '--symlink', 'usr/lib', '/lib',
    '--symlink', 'usr/lib64', '/lib64', '--proc', '/proc', '--dev', '/dev',
    '--size', '134217728', '--tmpfs', '/tmp', '--size', '16777216', '--tmpfs', '/work',
    '--ro-bind', adapter + '/node', '/acp/node', '--ro-bind', runner, '/runner.mjs',
    ...(acp ? ['--ro-bind', adapter + '/node_modules', '/acp/node_modules',
      '--ro-bind', cli + '/node_modules', '/codex/node_modules'] : []),
    '--remount-ro', '/', '--chdir', '/work', '--', '/acp/node', '/runner.mjs'];
}

// A sandbox process can forge its entire output. Never accept a destination,
// header, stored response reference, hosted tool or provider from it.
export function modelRequest(request) {
  const localTools = tools => Array.isArray(tools) && tools.every(tool => ['function', 'custom'].includes(tool?.type));
  const toolsOnly = tools => Array.isArray(tools) && tools.every(tool =>
    tool?.type === 'namespace' ? localTools(tool.tools) : localTools([tool]));
  if (request.model !== 'gpt-6.2-astra' || request.stream !== true || !Array.isArray(request.input) ||
      request.input.some(item => item?.type === 'additional_tools' ? !toolsOnly(item.tools) :
        !['message', 'function_call', 'function_call_output', 'reasoning',
        'custom_tool_call', 'custom_tool_call_output'].includes(item?.type) ||
        (item.content && (!Array.isArray(item.content) || item.content.some(part =>
          !['input_text', 'output_text'].includes(part?.type))))) ||
      (request.tools !== undefined && !toolsOnly(request.tools))) throw Error();
  return { model: request.model, instructions: request.instructions, input: request.input,
    tools: request.tools, stream: true, store: false, reasoning: { effort: 'medium' }, max_output_tokens: 8192 };
}

async function responses(request, signal) {
  const { OPENAI_API_KEY: key } = JSON.parse(await readFile(join(homedir(), '.codex/auth.json'), 'utf8'));
  if (typeof key !== 'string' || !key) throw Error();
  const result = await fetch('https://api.openai.com/v1/responses', { method: 'POST', redirect: 'error', signal,
    headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + key },
    body: JSON.stringify(request) });
  if (!result.ok) throw Error();
  return result.body;
}

export async function runSandbox(params, signal, sensitive, relay = responses) {
  const acp = params.action === 'acp';
  const deadline = AbortSignal.timeout(acp ? 120000 : 15000);
  const stop = signal ? AbortSignal.any([signal, deadline]) : deadline;
  const child = spawn('/usr/bin/systemd-run', sandboxArgs(acp), {
    cwd: '/', env: { XDG_RUNTIME_DIR: '/run/user/' + process.getuid() }, signal: stop,
    killSignal: 'SIGKILL', stdio: ['pipe', 'pipe', 'ignore'] });
  const finished = once(child, 'close').catch(() => [-1]);
  child.stdin.on('error', () => child.kill('SIGKILL'));
  const write = value => child.stdin.write(JSON.stringify(value) + '\n');
  let count = 0, size = 0, result;
  child.stdout.on('data', data => {
    size += data.length;
    if (size > 4000000) child.kill('SIGKILL');
  });
  try {
    write(params);
    for await (const line of createInterface({ input: child.stdout })) {
      const value = JSON.parse(line);
      if (result || sensitive(line)) throw Error();
      if (!value.request) { result = value; continue; }
      if (!acp || ++count > 6 || sensitive(value.request)) throw Error();
      let bytes = 0;
      for await (const chunk of await relay(modelRequest(value.request), stop)) {
        bytes += chunk.length;
        if (bytes > 4000000) throw Error();
        write({ chunk: Buffer.from(chunk).toString('base64') });
      }
      write({});
    }
    if ((await finished)[0] !== 0 || !result || (acp && !count)) throw Error();
    return result;
  } finally { child.kill('SIGKILL'); }
}
