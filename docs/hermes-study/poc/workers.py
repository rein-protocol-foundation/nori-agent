"""Real executor clients. All model decisions are scripted on loopback."""
import json,os,shlex,threading,subprocess,time,shutil
from http.server import BaseHTTPRequestHandler,ThreadingHTTPServer
from pathlib import Path
from terminal_backends.process_registry import ProcessRegistry
from probe import reuse
source='plugins/rein-acp/acp-failure.mjs'
prompt='Add EHOSTUNREACH to the network category in '+source
def git(root,*args):
    return subprocess.check_output(['git',*args],cwd=root,text=True)
def checkout(name):
    root=Path.home()/name
    (root/source).parent.mkdir(parents=True)
    shutil.copy(Path(os.environ['NORI'])/source,root/source)
    git(root,'init','-q')
    git(root,'add',source)
    git(root,'-c','user.name=study','-c','user.email=test@example.invalid','commit','-qm','baseline')
    return root

def verify(root):
    diff=git(root,'diff','HEAD','--name-only').strip()
    check="""import {classifyAcpOutcome as f} from './plugins/rein-acp/acp-failure.mjs';
    for(const code of ['EHOSTUNREACH','ENETUNREACH']) if(!f({status:'failed',error:code})?.signals.includes('network')) process.exit(1);
    if(f({status:'succeeded',report:'done'})) process.exit(1)"""
    passed=subprocess.run(['node','--input-type=module','-e',check],cwd=root).returncode==0
    old=(Path(os.environ['NORI'])/source).read_text()
    return passed and diff==source and (root/source).read_text()==old.replace('ENETUNREACH','EHOSTUNREACH|ENETUNREACH',1)

class Model(BaseHTTPRequestHandler):
    def log_message(self,*args): pass
    def do_POST(self):
        body=json.loads(self.rfile.read(int(self.headers['content-length'])))
        codex='responses' in self.path
        done='function_call_output' in json.dumps(body.get('input',[])) if codex else 'tool_result' in json.dumps(body.get('messages',[]))
        if not codex:
            stage=getattr(self.server,'stage',0);self.server.stage=stage+1;done=stage>=2
        print('wire',self.path.split('?')[0],done,flush=True)
        events=[]
        def send(kind,**kw): events.append(dict(type=kind,**kw))
        if codex:
            resp=dict(id='resp_trial',object='response',model=body['model'],created_at=int(time.time()),output=[])
            send('response.created',response={**resp,'status':'in_progress'})
            if done:
                item=dict(id='msg_a',type='message',role='assistant',content=[dict(type='output_text',text='Done')])
            else:
                cmd="sed -i '' 's/ENETUNREACH/EHOSTUNREACH|ENETUNREACH/' "+source
                item=dict(id='fc_a',type='function_call',call_id='call_a',name='exec_command',arguments=json.dumps(dict(cmd=cmd)))
            send('response.output_item.added',output_index=0,item=item)
            send('response.output_item.done',output_index=0,item=item)
            send('response.completed',response={**resp,'status':'completed','output':[item]})
        else:
            msg=dict(id='msg_trial',type='message',role='assistant',model=body['model'],content=[],stop_reason=None,usage=dict(input_tokens=1,output_tokens=1))
            send('message_start',message=msg)
            if done:
                block=dict(type='text',text=''); delta=dict(type='text_delta',text='Done')
            else:
                block=dict(type='tool_use',id='toolu_'+str(stage),name='Edit' if stage else 'Read',input={})
                data=dict(file_path=str(self.server.root/source),content=(Path(os.environ['NORI'])/source).read_text().replace('ENETUNREACH','EHOSTUNREACH|ENETUNREACH',1))
                data.pop('content')
                if stage:data.update(old_string='ENETUNREACH',new_string='EHOSTUNREACH|ENETUNREACH')
                delta=dict(type='input_json_delta',partial_json=json.dumps(data))
            send('content_block_start',index=0,content_block=block)
            send('content_block_delta',index=0,delta=delta)
            send('content_block_stop',index=0)
            send('message_delta',delta=dict(stop_reason='end_turn' if done else 'tool_use',stop_sequence=None),usage=dict(output_tokens=1))
            send('message_stop')
        payload=''.join('event: '+e['type']+'\ndata: '+json.dumps(e)+'\n\n' for e in events).encode()
        self.send_response(200);self.send_header('Content-Type','text/event-stream');self.send_header('Content-Length',str(len(payload)));self.end_headers();self.wfile.write(payload)

def run_worker(name):
    root=checkout(name)
    assert not verify(root)
    srv=ThreadingHTTPServer(('127.0.0.1',0),Model);srv.root=root
    threading.Thread(target=srv.serve_forever,daemon=True).start()
    url='http://127.0.0.1:'+str(srv.server_port)
    home=Path.home()/(name+'-home');home.mkdir()
    base=['env','-i','HOME='+str(home),'PATH='+os.environ['PATH']]
    if name=='codex':
        args=['CODEX_HOME='+str(home),'OPENAI_API_KEY=fixture','codex','exec','--ignore-user-config','--ephemeral','--json','-s','workspace-write','-m','gpt-5.4','-c','model_provider="fixture"','-c',f'model_providers.fixture={{name="fixture",base_url="{url}/v1",wire_api="responses"}}',prompt]
    else:
        args=['ANTHROPIC_BASE_URL='+url,'ANTHROPIC_API_KEY=fixture','CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC=1','claude','--bare','-p',prompt,'--tools','Read,Edit','--allowedTools','Read,Edit','--permission-mode','acceptEdits','--max-turns','4','--output-format','json']
    r=ProcessRegistry();t=time.monotonic()
    p=r.spawn_local(shlex.join(base+args),cwd=str(root),task_id=name)
    out=r.wait(p.id,timeout=30)
    if out['status']=='timeout':r.kill_process(p.id)
    srv.shutdown()
    ok=verify(root)
    print(name,out['status'],out.get('exit_code'),round(time.monotonic()-t,2),'verified',ok,flush=True)
    if not ok:print(r.poll(p.id).get('output_preview','')[-950:])
    return ok and out.get('exit_code')==0
if __name__=='__main__':
    import sys
    assert run_worker(sys.argv[1])
