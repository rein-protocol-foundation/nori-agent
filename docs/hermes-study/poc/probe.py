import asyncio, json, subprocess
from pathlib import Path
from types import SimpleNamespace as NS
from hermes_cli import plugins as hp
from tools.registry import registry
from gateway.run_inbound_hooks import GatewayInboundHooksMixin

def reuse(op,data):
    return json.loads(subprocess.check_output(['node',Path(__file__).with_name('reuse.mjs')],
        input=json.dumps(dict(op=op,data=data)), text=True,timeout=3))

def register(ctx):
    def guard(tool_name,args,**kw):
        if tool_name=='terminal' and (reuse('guard',args) or {}).get('block'):
            return dict(action='block',message='protected')
    def inbound(event,**kw):
        if event.text=='fault':
            raise RuntimeError('synthetic membership outage')
        if event.text=='deny':
            return dict(action='skip')
    ctx.register_hook('pre_tool_call',guard)
    ctx.register_hook('pre_gateway_dispatch',inbound)
    ctx.register_hook('transform_llm_output',lambda response_text,platform,**kw:
                      reuse('format',response_text) if platform=='slack' else None)
    ctx.register_tool('review_fixture','study',dict(name='review_fixture',description='Classify a synthetic executor outcome',
        parameters=dict(type='object',properties={k:dict(type='string') for k in ['status','report']})),
        lambda args:json.dumps(dict(category=reuse('review',args))))

def context():
    return hp.PluginContext(hp.PluginManifest(name='study',source='user'),hp.get_plugin_manager())

if __name__=='__main__':
    register(context())
    for command,expected in [('rm /fixture/protected/a',True),('git status',False)]:
        assert bool(hp.get_pre_tool_call_block_message('terminal',dict(command=command)))==expected
    print('guard deny/allow OK')
    for text,category in [('Blocked before branch creation. gh auth login required','environment'),
                          ('Blocked: failing tests','task'),('OK',None)]:
        out=registry.dispatch('review_fixture',dict(status='succeeded',report=text))
        assert json.loads(out)['category']==category,out
    print('clean-exit classification OK x3')
    raw=r'Heading\n\n1. **item**\n2. next'
    result=hp.invoke_hook('transform_llm_output',response_text=raw,platform='slack')
    assert raw.replace(r'\n','\n') in result,result
    print('format OK')
    for msg in ['allow','deny','fault']:
        result=asyncio.run(GatewayInboundHooksMixin()._hm_pre_gateway_dispatch_hook(NS(text=msg),NS(platform=None,chat_id='test')))
        print(msg,'continued' if result else 'dropped')
        assert bool(result)==(msg!='deny')
    for case in ['valid','expired','absent','wrong','collision']:
        assert reuse('proof',case)==(case=='valid')
    print('TS proof grant and 4 denials OK')
