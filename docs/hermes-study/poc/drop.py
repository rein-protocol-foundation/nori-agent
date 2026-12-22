from tests.fakes.fake_llm_provider import FakeLLMServer,Hang,Text,write_hermes_home
from pathlib import Path
import os
with FakeLLMServer([Hang(seconds=0.1),Text('recovered')]) as srv:
    write_hermes_home(Path(os.environ['HERMES_HOME']),srv.base_url)
    from run_agent import AIAgent
    a=AIAgent(provider='custom',base_url=srv.base_url,api_key='fixture',model='fake-model',quiet_mode=True,enabled_toolsets=['terminal'],max_iterations=3)
    result=a.run_conversation('Connectivity check',task_id='drop')
    a.close()
    print('requests',len(srv.main_requests()),'recovered',result.get('final_response')=='recovered')
