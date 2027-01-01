import {scheduler} from '../skills/index.js';
import type {Observation,Participant} from '@sillyrealms/contracts/observation';
import type {deletionTasks} from './run-deleted.js';
import type {Attachment,CreateInstances,HookInputs,LifecycleHooks,WorldAccess} from './extension.js';
import type {AgentExecution,AgentFinishedInput} from '@sillyrealms/contracts/hooks';
import type {RunDataReader,RunDataWriter} from '../threads/index.js';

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
export type HookData=(namespace:string,provider:string,signal:AbortSignal)=>(RunDataReader|RunDataWriter)&{check?():void};
export type DispatchOptions={trace?:Observation;data?:HookData;access?:WorldAccess;instance?:string};

function scopeState(access:WorldAccess|undefined,check:()=>void,writable:boolean,origin?:string):WorldAccess {
  const state=access?.state;
  if(!state)return {};
  return {state:{
    query(request){check();return state.query(request);},
    latestRunSnapshot(request){check();return state.latestRunSnapshot(request);},
    previousRunSnapshot(request){check();return state.previousRunSnapshot(request);},
    ...writable&&state.update&&{update(request:unknown){
      check();
      const target=(request as {target?:{scope?:string;runId?:string}}|null)?.target;
      if(origin&&target?.scope==='run'&&target.runId!==origin)throw Error('INVALID_RUN');
      return state.update!(request);
    }},
  }};
}

function isWriter(rows:RunDataReader|RunDataWriter):rows is RunDataWriter{return 'set' in rows;}
type Write={key:string;operation:string;result:string;version?:number};
function observedRows(rows:RunDataWriter,writes:Write[]):RunDataWriter{
  function record<T extends boolean|{version:number}>(operation:string,key:string,write:()=>T){
    try{
      const result=write();
      writes.push({key,operation,result:result===false?'absent':'committed',...typeof result==='object'&&{version:result.version}});
      return result;
    }catch(error){
      writes.push({key,operation,result:error instanceof Error&&/^[A-Z_0-9]+$/.test(error.message)?error.message:'WRITE_FAILED'});
      throw error;
    }
  }
  return {...rows,set:(key,value,version)=>record('set',key,()=>rows.set(key,value,version)),
    delete:(key,version)=>record('delete',key,()=>rows.delete(key,version))};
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
  const schedule=scheduler();
  let pending=0;
  function acquire(ids:readonly string[],mode?:AgentExecution['mode']){
    const lease=instances.acquire(ids,mode);
    const extra:(()=>void)[]=[];
    function include(id:string){
      if(lease.bound.has(id))return;
      const source=instances.lookup(id);
      if(!source)throw Error('PLUGIN_UNAVAILABLE');
      extra.push(source.retain());
      lease.bound.set(id,source);
    }
    function dispatch<K extends keyof LifecycleHooks>(name:K,param:HookInputs[K],execution:AgentExecution,
      {trace,data,access,instance:owner}:DispatchOptions={}){
      const terminal=name==='agentFinished'?param as AgentFinishedInput:undefined;
      const writable=execution.mode==='run'&&(!terminal||terminal.status==='completed');
      const {tag,...publicExecution}=execution;
      const visible=terminal&&execution.mode!=='run'&&terminal.text!==undefined?
        Object.fromEntries(Object.entries(terminal).filter(([key])=>key!=='text')):param;
      const observation=observeHook(trace,name,{...publicExecution,...visible});
      for(const [id,instance] of lease.subscribers.get(name)??[]) {
        const fn=instance.hooks?.[name];
        if(!fn||instance.abort.signal.aborted)continue;
        const own=execution.caller.type==='plugin'&&execution.caller.id===id&&!!owner&&owner===instance.instanceId;
        const {child,end}=observation.begin(instance.participant??{providerType:'plugin',providerId:id,name:id});
        const lifetime=new AbortController();
        const signal=AbortSignal.any([instance.abort.signal,lifetime.signal]);
        const release=instance.retain();
        pending++;
        let events:ReturnType<typeof bindHookEvents>;
        const writes:Write[]|undefined=child&&writable?[]:undefined;
        function close(cause?:{cause:unknown}){
          if(lifetime.signal.aborted)return;
          clearTimeout(timeout);
          signal.removeEventListener('abort',onAbort);
          lifetime.abort();
          events?.close();
          if(writes?.length)child?.put('processing',{writes});
          pending--;
          release();
          if(cause&&!instance.abort.signal.aborted)console.error({code:'HOOK_FAILED',id,name});
          end(instance.abort.signal.aborted,cause);
        }
        const onAbort=()=>close();
        const timeout=setTimeout(()=>close({cause:Error('HOOK_TIMEOUT')}),60_000);
        timeout.unref();
        signal.addEventListener('abort',onAbort,{once:true});
        try{
          const ns=instance.source?.runDataNamespace;
          const rows=ns&&data?data(ns,id,signal):undefined;
          const check=()=>{signal.throwIfAborted();rows?.check?.();};
          events=bindHookEvents(id,execution,signal,publish,child,execution.runId?check:undefined);
          const runData=rows&&!writable?{get:rows.get,page:rows.page}:
            rows&&writes&&isWriter(rows)?observedRows(rows,writes):rows;
          const ctx=Object.freeze({...access,...scopeState(access,check,writable,terminal&&execution.runId),
            execution:snapshot(own&&tag!==undefined?execution:publicExecution),signal,captureError:!!child,
            ...events?.session,...runData&&{runData}});
          const result=fn(snapshot(own?param:visible) as HookInputs[K],ctx);
          if(result&&typeof (result as PromiseLike<unknown>).then==='function')
            void Promise.resolve(result).then(()=>close(),cause=>close({cause}));
          else close();
        }catch(cause){close({cause});}
      }
      observation.dispatched();
    }
    return {bound:lease.bound,lookup:instances.lookup,schedule,include,dispatch,release(){
      for(const done of extra.splice(0))done();
      lease.release();
    }};
  }
  const register=(id:string,extension:Attachment)=>prepareRegistration(id,extension,false)();
  return {...instances,notifyDeleted,register,acquire,notificationsPending:()=>pending>0};
}
export type Registry=ReturnType<typeof registry>;
export type Acquired=ReturnType<Registry['acquire']>;
