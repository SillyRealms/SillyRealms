import {executionHookNames} from '@sillyrealms/contracts/plugin';
import type {AgentExecution,AgentFinishedInput,RunUsage} from '@sillyrealms/contracts/hooks';
import type {Observation,Mode,Source} from '@sillyrealms/contracts/observation';
import type {RuntimeMetadata,RunOutcome} from '../agent/index.js';
import type {Reply} from '../agent/model.js';
import type {ExecutionHooks} from '../agent/hooks.js';
import type {Acquired,DispatchOptions} from './hooks.js';
import {randomUUID} from 'node:crypto';
import type {Target} from '@sillyrealms/contracts/session';
import {plan,type Request,type Origin} from './plan.js';
import type {Threads} from '../threads/index.js';

export type Capture=(start:{sessionId:string;mode:Mode;source:Source;executionId:string;supported:readonly string[]})=>Observation;

// Instrumentation is optional. A failing sink cannot change admission or model execution.
function optional<T>(read:()=>T){
  try{return read();}catch{return undefined;}
}
function observe(sink:Observation):Observation{
  return {
    begin(kind,meta,parent){
      const span=optional(()=>sink.begin(kind,meta,parent));
      return {nodeId:span?.nodeId??'',
        put:(part,value)=>optional(()=>span?.put(part,value)),
        end:(status,info)=>optional(()=>span?.end(status,info)),
        fail:(error,cancelled)=>optional(()=>span?.fail(error,cancelled))};
    },
    update:info=>optional(()=>sink.update(info)),
    finish:(status,reason,error)=>optional(()=>sink.finish(status,reason,error)),
  };
}
// Invalid requests get an initialization diagnostic, never an execution context or hooks.
export function initialize(task:Request,tip:Threads['tip'],target?:Target,origin?:Origin,capture?:Capture){
  origin?.verify();
  const executionId=randomUUID(),{mode}=task;
  const source=origin?.observe&&target&&capture?optional(origin.observe):undefined;
  const trace=source&&target&&capture?optional(()=>observe(capture({
    sessionId:target.sessionId,mode,source,executionId,supported:executionHookNames[mode],
  }))):undefined;
  const initial=trace?.begin('initialize');
  try{
    const request=plan(executionId,task,target,origin);
    const {meta}=request;
    const thread=meta.mode==='complete'?null:meta.target;
    const throughRunId=thread?tip(thread)?.runId??null:null;
    if(initial){
      const input={...request.req};
      delete input.tag;
      initial.put('input',{source,mode,executionId,input});
      trace?.update({modelId:meta.modelConfigId,...'agentId' in meta&&{agentId:meta.agentId},
        ...thread&&{threadId:thread.threadId}});
    }
    return {...request,trace,initial,throughRunId,thread};
  }catch(error){
    const reason=error instanceof Error&&error.name==='ZodError'?'INVALID_REQUEST':code(error);
    trace?.finish('failed',reason,Error(reason));
    throw error;
  }
}

function identity(meta:RuntimeMetadata):AgentExecution{
  const {mode,executionId,caller,modelConfigId,tag,target}=meta;
  return {executionId,mode,modelConfigId,...target,...'agentId' in meta&&{agentId:meta.agentId},
    ...tag!==undefined&&{tag},caller:caller.kind==='platform'?{type:'platform'}:
      {type:caller.kind,id:caller.providerId,componentId:caller.componentId}};
}
function code(error:unknown){
  const name=error instanceof Error&&'code' in error?error.code:error instanceof Error?error.message:null;
  return typeof name==='string'&&/^[A-Z][A-Z_0-9]*$/.test(name)?name:'EXECUTION_FAILED';
}

type Publish=(name:'agent.started'|'agent.finished',data:Record<string,unknown>)=>void;
export function execution(request:ReturnType<typeof initialize>,lease:Acquired,signal:AbortSignal,publish:Publish){
  const {meta,req,trace,initial}=request;
  const options:DispatchOptions={...trace&&{trace},...meta.caller.kind!=='platform'&&{instance:meta.caller.instance}};
  const userText=meta.mode==='run'&&'input' in req?{userText:req.input}:{};
  let current=identity(meta),started=false;
  let usage:RunUsage|undefined,finishReason:Reply['finishReason']|undefined;
  // Project only the public execution identity. Hook inputs may contain caller-private data.
  function notify(timestamp:number,status?:AgentFinishedInput['status']){
    const {sessionId,threadId,runId,mode,executionId,agentId,caller}=current;
    if(!sessionId)return;
    publish(status?'agent.finished':'agent.started',{
      sessionId,executionId,mode,agentId:agentId??null,caller,timestamp,
      ...threadId&&{threadId},...runId&&{runId},...status&&{status},
    });
  }
  function start(){
    if(started)return;
    started=true;
    const timestamp=Date.now();
    notify(timestamp);
    lease.dispatch('agentStarted',{timestamp,...userText},current,options);
  }
  const hooks:ExecutionHooks={
    beforeCompaction:p=>lease.dispatch('beforeCompaction',{timestamp:Date.now(),...p},current,options),
    afterCompaction:p=>lease.dispatch('afterCompaction',{timestamp:Date.now(),...p},current,options),
    beforeModelRequest:p=>lease.dispatch('beforeModelRequest',{timestamp:Date.now(),...p},current,options),
    afterModelRequest:p=>lease.dispatch('afterModelRequest',{timestamp:Date.now(),...p},current,options),
    messageCommitted:p=>lease.dispatch('messageCommitted',{timestamp:Date.now(),...p},current,options),
  };
  return {options,trace,initial,hooks,start,
    accepted({runId,contextIds,userEntryId,tipEntryId}:import('../agent/history.js').Receipt){
      current={...current,runId};
      lease.dispatch('runAccepted',{timestamp:Date.now(),contextIds,userEntryId,tipEntryId},current,options);
    },
    usage(value:RunUsage){usage=value;},
    finished(value:Reply['finishReason']){finishReason=value;},
    finish(result:RunOutcome|Reply|undefined,versions:Record<string,string|number>,error?:unknown){
      // Even a failed attempt to acquire the thread is an execution once a valid identity exists.
      start();
      const formal=result&&'throughEntryId' in result?result:undefined;
      const reason=formal?.stopReason;
      const stopped=reason==='cancelled'||(!result&&!current.runId&&signal.aborted);
      const success=formal?formal.status==='completed':result?.finishReason==='stop';
      const status=success?'completed':stopped?'cancelled':'failed';
      const errorCode=stopped?'CANCELLED':!result?(current.runId?'SETTLEMENT_FAILED':code(error)):
        reason&&reason!=='length'?reason:undefined;
      usage=result?.usage??usage;
      finishReason=result?.finishReason??finishReason;
      const param:AgentFinishedInput={timestamp:Date.now(),status,...usage&&{usage},...finishReason&&{finishReason},
        ...errorCode&&{errorCode},...success&&result&&{...userText,text:result.text},
        ...formal&&{throughSeq:formal.throughSeq,throughEntryId:formal.throughEntryId,versions}};
      if(meta.mode==='run'&&!current.runId)delete options.data;
      notify(param.timestamp,status);
      lease.dispatch('agentFinished',param,current,options);
      if(trace){
        if(usage)trace.update({usage});
        if(result&&!formal){
          const span=trace.begin('settle');
          span.put('result',result);
          span.end();
        }
        trace.finish(status,reason??errorCode??finishReason,error);
      }
    },
  };
}
export type Execution=ReturnType<typeof execution>;
