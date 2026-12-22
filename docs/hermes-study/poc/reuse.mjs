// No generated source and no live host config.
import {readFileSync} from 'node:fs';
const load = p => import(process.env.NORI + '/' + p + '.mjs');
const {op, data} = JSON.parse(readFileSync(0,'utf8'));
let result;
if(op==='format') result=(await load('packages/reply-presentation/markdown')).normalizeReplyMarkdown(data,'slack');
if(op==='guard') result=(await load('plugins/rein-host-guard/guard')).createHostGuard({
 defaultCwd:'/fixture',protectedPaths:['/fixture/protected']
})({toolName:'exec',params:data});
if(op==='review') result=(await load('plugins/rein-acp/acp-failure')).classifyAcpOutcome(data)?.category;
if(op==='proof'){
 const {createIngressProofStore}=await import(process.env.NORI+'/plugins/rein-operations/ingress-proof.ts');
 const store=createIngressProofStore({now:()=>10});
 const scope={platform:'slack',workspaceId:'w',channelId:'c',userId:'u',eventId:'e'};
 const grant={runId:'trial',scope,proof:{},expiresAt:data==='expired'?9:20};
 if(data!=='absent')store.recordRun(grant);
 if(data==='collision')store.recordRun({...grant,scope:{...scope,eventId:'other'}});
 result=store.resolveRun({runId:'trial',scope:data==='wrong'?{...scope,userId:'other'}:scope}).ok;
}
console.log(JSON.stringify(result??null));
