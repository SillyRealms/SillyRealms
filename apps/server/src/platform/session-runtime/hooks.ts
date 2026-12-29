import type {Target} from '@sillyrealms/contracts/session';
import {scheduler} from '../skills/index.js';
import type {Observation,Participant} from '@sillyrealms/contracts/observation';
import type {deletionTasks} from './run-deleted.js';
import type {Attachment,CreateInstances,HookInputs,LifecycleHooks,WorldAccess} from './extension.js';
import type {WriteLease} from '../threads/index.js';
import type {ExecutionHooks} from '../agent/hooks.js';
import {bindHookEvents,type PublishProvider} from './plugin-events.js';

export function snapshot<T>(input:T):T {
  function deep(v:unknown) {
    if(v && typeof v==='object'&&!Object.isFrozen(v)) {
      Object.freeze(v);Object.values(v).forEach(deep);
    }
  }
  const result=structuredClone(input);deep(result);return result;
}
export function observeHook(trace:Observation|undefined,name:string,input:object){
  const hook=trace?.begin('hook',{name});
  hook?.put('input',input);
  let count=0,pending=0,failed=0,cancelled=false,dispatching=true;
  function finish(){
    if(dispatching||pending)return;
    hook?.end(count>0&&failed===count?'failed':failed||cancelled?'partialFailure':'completed',{count});
  }
  return {
    begin(participant:Participant){
      const child=trace?.begin('implementation',{name,index:++count,participant},hook);
      pending++;
      return {child,end(aborted:boolean,error?:{cause:unknown}){
        cancelled ||= aborted;
        if(error){
          if(!aborted)failed++;
          child?.fail(error.cause,aborted);
        }else child?.end(aborted?'cancelled':'completed');
        pending--;
        finish();
      }};
    },
    dispatched(){dispatching=false;finish();},
  };
}
export function registry(createInstances:CreateInstances,publish?:PublishProvider,drain?:(signal:AbortSignal)=>Promise<void>) {
  const instances=createInstances(drain);
  const {prepareRegistration,deletions}=instances;
  function notifyDeleted(input:HookInputs['runDeleted'],dispatch:ReturnType<typeof deletionTasks>['dispatch'],access?:WorldAccess){
    for(const instance of deletions){
      try{dispatch(instance.id,instance.abort.signal,instance.deleted!,input,access);}
      catch{console.error({code:'HOOK_UNAVAILABLE',id:instance.id,name:'runDeleted'});}
    }
  }
  function acquire(ids:readonly string[],target?:Pick<Target,'sessionId'>,mode?:'run'|'execute',access?:WorldAccess){
    const {subscribers,...lease}=instances.acquire(ids,target?mode:undefined);
    function dispatch<K extends keyof LifecycleHooks>(name:K,input:HookInputs[K],trace?:Observation,data?:WriteLease['hookData']) {
      const observation=observeHook(trace,name,input);
      for(const [id,instance] of subscribers.get(name)??[]) {
        const fn=instance.hooks?.[name];
        if(!fn||instance.abort.signal.aborted) continue;
        const {child,end}=observation.begin(instance.participant??{providerType:'plugin',providerId:id,name:id});
        const lifetime=new AbortController();
        const signal=AbortSignal.any([instance.abort.signal,lifetime.signal]);
        const bound=bindHookEvents(id,input,signal,publish,child);
        const release=instance.retain();
        const close=()=>{
          if(lifetime.signal.aborted)return;
          lifetime.abort();bound?.close();release();
        };
        const fail=(error:unknown)=>{
          close();
          console.error({code:'HOOK_FAILED',id,name});
          end(instance.abort.signal.aborted,{cause:error});
        };
        try {
          const ns=instance.source?.runDataNamespace;
          const runData=ns&&data?.(ns,id,signal);
          const ctx=Object.freeze({...access,signal,captureError:!!child,...bound?.session,...runData&&{runData}});
          const result=fn(snapshot(input),ctx);
          // A synchronous callback loses its capability before queued microtasks run.
          if(!result||typeof (result as PromiseLike<unknown>).then!=='function')close();
          void Promise.resolve(result).then(()=>{
            close();
            end(instance.abort.signal.aborted);
          },fail);
        }catch(error){fail(error);}
      }
      observation.dispatched();
    }
    return {...lease,dispatch};
  }
  const register=(id:string,extension:Attachment)=>prepareRegistration(id,extension,false)();
  return {...instances,schedule:scheduler(),notifyDeleted,register,acquire};
}
export type Registry=ReturnType<typeof registry>;
export type Identity={executionId:string;agentId:string;threadId:string;sessionId:string};
export type Acquired=ReturnType<Registry['acquire']>;
export function executionHooks(reg:Acquired,identity:Identity,mode:'run'|'execute',data:WriteLease['hookData'],trace?:Observation,beforeCompact?:()=>void):ExecutionHooks {
  const formal={...identity,mode:'run' as const,runId:identity.executionId};
  const step=()=>({...mode==='run'?formal:{...identity,mode:'execute' as const},timestamp:Date.now()});
  return {
    beforeCompaction:i=>{reg.dispatch('beforeCompaction',{...step(),...i},trace,data);beforeCompact?.();},
    afterCompaction:i=>reg.dispatch('afterCompaction',{...step(),...i},trace,data),
    beforeModelRequest:i=>reg.dispatch('beforeModelRequest',{...step(),...i},trace,data),
    afterModelRequest:i=>reg.dispatch('afterModelRequest',{...step(),...i},trace,data),
    beforeToolUse:i=>reg.dispatch('beforeToolUse',{...step(),...i},trace,data),
    afterToolUse:i=>reg.dispatch('afterToolUse',{...step(),...i},trace,data),
    messageCommitted:i=>{if(mode==='run')reg.dispatch('messageCommitted',{...formal,timestamp:Date.now(),...i},trace,data);},
  };
}
