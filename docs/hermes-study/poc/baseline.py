"""Same loopback coordinator protocol, embedded OpenClaw local mode, no ACP server."""
import shlex,json,os,subprocess,time,sys
from pathlib import Path
from tests.fakes.fake_llm_provider import FakeLLMServer,ToolCall,Text,Error
from workers import prompt,verify
root=Path.home()
home=root/'.openclaw'
home.mkdir()
for w in ['codex','claude']:
    with FakeLLMServer(([Error(503)] if w=='codex' else [])+[ToolCall('exec',{'command':shlex.join([sys.executable,str(Path(__file__).with_name('workers.py')),w])}),Text(w+' verified')]) as srv:
        provider=dict(baseUrl=srv.base_url,apiKey='fixture',api='openai-completions',models=[dict(id='fake-model',name='fixture',contextWindow=128000)])
        config=dict(models=dict(providers=dict(fixture=provider)),agents=dict(defaults=dict(model=dict(primary='fixture/fake-model'),workspace=str(root/'workspace'),skipBootstrap=True)),tools=dict(allow=['exec']))
        (home/'openclaw.json').write_text(json.dumps(config))
        cli=Path(os.environ['NORI'])/'vendor/openclaw/openclaw.mjs'
        t=time.monotonic()
        proc=subprocess.run(['node',cli,'agent','--local','--agent','main','--session-id','trial-'+w,'--timeout','45','--json','-m','Delegate to '+w+': '+prompt],cwd=root,env=dict(os.environ,PY=sys.executable,WORKER=str(Path(__file__).with_name('workers.py'))),text=True,capture_output=True,timeout=70)
        ok=(root/w).exists() and verify(root/w)
        print(w,round(time.monotonic()-t,2),proc.returncode,len(srv.main_requests()),ok,w+' verified' in proc.stdout,flush=True)
        if not ok:
            print(proc.stderr[:1400],proc.stdout[:450],flush=True)
            if len(srv.main_requests())>1:print(str(srv.main_requests()[-1]['messages'][-1])[:300])
