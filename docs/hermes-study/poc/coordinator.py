import os,time,json
from pathlib import Path
from tests.fakes.fake_llm_provider import FakeLLMServer, ToolCall, Text, Error, write_hermes_home
from workers import run_worker, prompt
from probe import context

with FakeLLMServer([Error(503),ToolCall('implement_fixture',{'worker':'codex'}),Text('codex verified'),
                    ToolCall('implement_fixture',{'worker':'claude'}),Text('claude verified')]) as srv:
    write_hermes_home(Path(os.environ['HERMES_HOME']),srv.base_url)
    from run_agent import AIAgent
    results={}
    def run(args,**kw):
        w=args['worker']
        assert w in ('codex','claude') and w not in results
        results[w]=run_worker(w)
        return json.dumps({'verified':results[w]})
    context().register_tool('implement_fixture','study',dict(name='implement_fixture',description='Delegate isolated fixture task',
        parameters=dict(type='object',properties=dict(worker=dict(type='string',enum=['codex','claude'])),required=['worker'])),run)
    for w in ['codex','claude']:
        a=AIAgent(provider='custom',base_url=srv.base_url,api_key='fixture',model='fake-model',quiet_mode=True,enabled_toolsets=['study'],max_iterations=4)
        t=time.monotonic()
        result=a.run_conversation('Delegate to '+w+': '+prompt,task_id=w)
        print(w,round(time.monotonic()-t,2),result.get('final_response'),results,len(srv.main_requests()),flush=True)
        a.close()
        assert results.get(w) and result.get('final_response')==w+' verified'
