import type {Context,Hono} from 'hono';
import type {Source} from '@sillyrealms/contracts/observation';
import type {Bindings} from '../binding.js';
import type {createSessionRuntime,Origin,RunRequest,TemporaryRequest,DirectRequest} from '../../platform/session-runtime/index.js';
import {requestFlow,type Track} from '../stream.js';
import type {Access} from '../access.js';
import type {Hub} from '../subscriptions.js';
import {id,json} from '../request.js';
import {ok} from '../response.js';
const base='/sessions/:id/threads/:threadId/runs';
type Server=Pick<ReturnType<typeof createSessionRuntime>,'sessionTasks'|'execute'|'complete'|'temporaryProgress'>;
export function agentRoutes(api:Hono,access:Access,server:Server,hub:Hub,track:Track,
  bindings:Bindings,plugin:(id:string)=>{name:string;version:string}){
  function origin(c:Context,sid?:string):Origin{
    const binding=c.req.header('X-SR-Binding')!==undefined?bindings.read(c,sid):undefined;
    if(binding&&!sid)throw Error('INVALID_BINDING');
    const observe=():Source=>{
      if(!binding)return {providerType:null,providerId:null,name:'Platform'};
      const {providerType,providerId,componentId}=binding;
      return {providerType,providerId,componentId,...providerType==='plugin'?plugin(providerId):{name:providerId}};
    };
    return {caller:binding?{kind:binding.providerType,providerId:binding.providerId,instance:binding.instance,componentId:binding.componentId}:
      {kind:'platform'},verify(){if(binding)bindings.verify(binding);},...sid&&c.req.header('X-SR-Trace')==='1'&&{observe}};
  }
  api.post(base,async c=>{
    const sessionId=await access.check(c);
    const threadId=id(c,'threadId');
    const raw=await json<RunRequest>(c);
    if(raw.threadId!==undefined&&raw.threadId!==threadId)throw Error('INVALID_THREAD');
    const caller=origin(c,sessionId);
    return requestFlow(track,c,async(signal,send,observe)=>{
      const {runId,status,stopReason,usage,text}=await server.sessionTasks(sessionId).run({...raw,threadId},{
        accepted({runId,userEntryId,tipEntryId}){
          observe(hub,sessionId,runId);
          send('accepted',{sessionId,threadId,runId,userEntryId,tipEntryId});
        },
      },signal,caller);
      return {runId,threadId,text,usage,status,stopReason};
    });
  });
  api.post(base+'/:runId/stop',async c=>{
    await server.sessionTasks(await access.check(c)).stop(id(c,'threadId'),id(c,'runId'));
    return ok({});
  });
  for(const op of ['complete','execute'] as const)api.post('/agent/'+op,async c=>{
    const {sessionId,...input}=await json<(TemporaryRequest|DirectRequest)&{sessionId?:string}>(c);
    if(sessionId!==undefined&&(typeof sessionId!=='string'||!sessionId))throw Error('INVALID_SESSION');
    if(sessionId)await access.check(c,sessionId);
    const caller=origin(c,sessionId);
    const runtime=sessionId?server.sessionTasks(sessionId):server;
    return requestFlow(track,c,async(signal,send)=>{
      const progress=server.temporaryProgress(send);
      const {text,finishReason,usage}=op==='complete'?
        await runtime.complete(input as DirectRequest,progress,signal,caller):
        await runtime.execute(input as TemporaryRequest,progress,signal,caller);
      return {text,finishReason,usage};
    });
  });
}
