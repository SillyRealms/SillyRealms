import type {CreateInstances} from './extension.js';
import {temporaryProgress} from './progress.js';
export type {Origin} from './plan.js';
import type {Target,Session,SessionInfo} from '@sillyrealms/contracts/session';
import {patchSchema} from '../sessions/index.js';
import type {ComponentRequest} from '@sillyrealms/contracts/stage';
import type {Patch} from '../sessions/index.js';
import {snapshot,registry} from './hooks.js';
import {collectUI,components} from './ui.js';
import {tasks,type Services} from './invoke.js';
import {patch,mainThreadId} from './selection.js';
import {bindWorld} from './bind.js';
import {deletionTasks} from './run-deleted.js';
import {publish} from './run.js';

export type {Services,RunRequest,TemporaryRequest,DirectRequest} from './invoke.js';
export type {Source,LifecycleHooks,HookInputs} from './extension.js';
export {mainThreadId} from './selection.js';

export function createSessionRuntime(s:Services,createInstances:CreateInstances) {
  const deletions=deletionTasks();
  const reg=registry(createInstances,event=>s.publishProvider?.(event),deletions.drain);
  const active=tasks(s,reg);
  const {execute,complete}=active.calls();
  function sessionTasks(sessionId:string,authorize:()=>void=()=>{}){
    return {
      ...active.calls(()=>executionTarget(sessionId),authorize),
      stop:(threadId:string,runId:string)=>active.stop(sessionId,threadId,runId),
    };
  }
  function executionTarget(sessionId:string):Target{
    const {agentId,apiModelConfigId,thinkingLevel}=s.sessions.get(sessionId).runtimeConfig;
    return snapshot({sessionId,runtimeConfig:{agentId,apiModelConfigId,thinkingLevel}});
  }
  function info({id:sessionId,title,runtimeConfig}:Session):SessionInfo{
    let effectiveAgentId:string|null=runtimeConfig.agentId;
    try{s.requireAvailable(effectiveAgentId);}
    catch(error){
      if(!(error instanceof Error)||error.message!=='PRESET_MISSING')throw error;
      effectiveAgentId=null;
    }
    return snapshot({sessionId,title,runtimeConfig,effectiveAgentId});
  }
  async function change(sessionId:string,raw:Patch) {
    const body=patchSchema.parse(raw);
    const availableUI='ui' in body?(await collectUI(reg,{sessionId:s.sessions.requireSession(sessionId)},new AbortController().signal,s)).ui:[];
    const before=s.sessions.get(sessionId);
    const result=patch(s.sessions,{requireAvailable:s.requireAvailable,requireText:s.requireText,
      defaultModel:s.defaultModel,availableUI},sessionId,body);
    if(JSON.stringify(before)!==JSON.stringify(result))publish(s,'session.configuration.updated',{sessionId});
    return info(result);
  }
  function getSessionRuntime(sessionId:string,authorize:()=>void=()=>{}) {
    authorize();
    const target=Object.freeze({sessionId:s.sessions.requireSession(sessionId)});
    return Object.freeze({
      get target(){return executionTarget(sessionId);},
      describe:()=>({...info(s.sessions.get(sessionId)),world:s.world?.display(sessionId)??null}),
      directory:(signal=new AbortController().signal)=>collectUI(reg,target,signal,s),
      components:(request:ComponentRequest,signal=new AbortController().signal)=>components(reg,target,request,signal,s),
      ...sessionTasks(sessionId,authorize),
    });
  }
  return {busy:()=>active.busy()||deletions.busy()||reg.notificationsPending(),getSessionRuntime,sessionTasks,execute,complete,temporaryProgress,register:reg.register,prepareRegistration:reg.prepareRegistration,hasExtension:(id:string)=>!!reg.lookup(id),
    extensionInUse:(id:string)=>reg.inUse(id,signal=>deletions.hasPending(signal)),
    async close(){await Promise.all([deletions.close(),active.close()]);reg.close();},
    patch:change,info,requireSession:s.sessions.requireSession,
    createThread(sessionId:string,threadId:string){
      const target={sessionId,threadId};
      s.threads.create(target);
      publish(s,'thread.created',target);
    },
    deleteTail(sessionId:string,threadId:string,runId?:string){
      return s.sessions.transaction(()=>{
        const deleted=s.threads.deleteTail({sessionId,threadId},runId);
        s.sessions.touch(sessionId);
        return Object.freeze({sessionId,...deleted,timestamp:Date.now()});
      },result=>{
        if(reg.deletions.size)reg.notifyDeleted(result,deletions.dispatch,bindWorld(s,sessionId,threadId,result.latestRunId).access);
        publish(s,'run.deleted',result);
      });
    },
    removeThread(sessionId:string,threadId:string){
      if(threadId===mainThreadId) throw Error('MAIN_THREAD_REQUIRED');
      const target={sessionId,threadId};
      s.threads.remove(target);
      publish(s,'thread.deleted',target);
    },
  };
}
export type SessionRuntime=ReturnType<ReturnType<typeof createSessionRuntime>['getSessionRuntime']>;
