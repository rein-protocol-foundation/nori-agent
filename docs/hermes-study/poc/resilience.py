import sys,time,subprocess,os,shlex
from pathlib import Path
from terminal_backends.process_registry import ProcessRegistry
from workers import run_worker
from probe import reuse
root=Path.home()
r=ProcessRegistry()
def start(cmd,key):
    return r.spawn_local(cmd,cwd=str(root),task_id=key,session_key='fixture-'+key).id

if len(sys.argv)>1:
    r.recover_from_checkpoint()
    job=start('sleep 5; echo finished > receipt','restart')
    r._write_checkpoint()
    (root/'owner').write_text(job)
    os._exit(9)
# Bounded observation, no indefinite sleeps.
a=start('echo working; sleep 4; echo final; echo one > one','a')
b=start('echo two > two','b')
assert r.wait(b,5)['exit_code']==0
assert r.wait(a,1)['status']=='timeout'
assert 'working' in r.poll(a)['output_preview']
assert r.wait(a,8)['exit_code']==0 and 'final' in r.poll(a)['output_preview']
assert [f.read_text().strip() for f in [root/'one',root/'two']]==['one','two']
print('parallel markers + progress + non-destructive wait timeout OK')
job=start('sleep 30','limit')
assert r.wait(job,1)['status']=='timeout'
r.kill_process(job)
print('deadline kill',r.wait(job,5)['status'],r.poll(job).get('exit_code'))
for err in ['Blocked: gh auth login required','Blocked: could not resolve host','Blocked: Permission denied (publickey)']:
    assert reuse('review',dict(status='succeeded',report=err))=='environment'
print('3 environment blocks OK')
job=start('kill -KILL $$','lost')
code=r.wait(job,5).get('exit_code')
assert code and not (root/'codex').exists()
print('unexpected termination',code)
assert run_worker('codex')
print('fresh delegation passed')
subprocess.run([sys.executable,__file__,'crash'],timeout=12,check=False)
restored=ProcessRegistry()
n=restored.recover_from_checkpoint()
sid=(root/'owner').read_text()
print('adopted',n,restored.poll(sid).get('status'))
time.sleep(6)
print('post-exit',restored.poll(sid),'receipt',(root/'receipt').exists())
