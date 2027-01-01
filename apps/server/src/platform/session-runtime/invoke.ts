import type {RunRequest,TemporaryRequest,DirectRequest} from '@sillyrealms/contracts/agent-ui';
export type {RunRequest,TemporaryRequest,DirectRequest} from '@sillyrealms/contracts/agent-ui';
import type {Target} from '@sillyrealms/contracts/session';
import type {BoundModel,Reply} from '../agent/model.js';
import type {ProgressObserver,RunObserver} from '../agent/execute.js';
import type {Sessions} from '../sessions/index.js';
import type {Threads,WriteLease,RunDataReader,ThreadRef} from '../threads/index.js';
import {run,execute,complete,type RunOutcome} from '../agent/index.js';
import type {HookData,Registry} from './hooks.js';
import type {PublishProvider} from './plugin-events.js';
import {bind,bindWorld,selectExecution,type Resolved,type WorldCall} from './bind.js';
import {initialize,execution,type Capture} from './execution.js';
import type {Request,Origin} from './plan.js';
import {publish,recording} from './run.js';

export interface Services {
  pluginStatus?:(id:string)=>'missing'|'disabled'|'failed'|'active';
  world?:{
    provide(args:WorldCall):Promise<import('../agent/capabilities.js').CapabilityProvider>;
    state?:Record<'query'|'update',(sessionId:string,request:unknown,window?:{threadId:string;throughRunId:string|null})=>unknown>;
    binding(sessionId:string):{worldId:string;userCharacterId:string;openingId:string}|null;
    display(sessionId:string):import('@sillyrealms/contracts/session').WorldDisplay|null;
    directory(id:string,styleFailed:()=>void):Promise<import('@sillyrealms/contracts/stage').DirectoryItem|undefined>;
    revision(id:string):number;
    components(id:string,ids:readonly string[]):Promise<readonly import('@sillyrealms/contracts/stage').ComponentSource[]>;
  };
  displayOrder?:(a:string,b:string)=>number;
  capture?:Capture;
  uiFailures?:(registered:ReadonlySet<string>)=>string[];
  sessions:Pick<Sessions,'get'|'requireSession'|'updateUI'|'updatePreference'|'update'|'touch'|'transaction'>;
  threads:Pick<Threads,'acquire'|'markStopping'|'tip'|'active'|'history'|'create'|'remove'|'deleteTail'|'runData'>;
  resolve(id:string,report?:(changes:object[])=>void):Resolved;
  requireAvailable(id:string):void;
  requireText(id:string):{thinkingLevels:readonly string[]};
  defaultModel():string|null;
  bindText(id:string,signal:AbortSignal):Promise<BoundModel>;
  publish?(name:string,data:Readonly<Record<string,unknown>>):void;
  publishProvider?:PublishProvider;
}

// Read the same upper boundary even when a notification outlives the inference signal.
function temporaryData(threads:Services['threads'],target:ThreadRef,entryId:string|null):HookData{
  return (namespace,_,signal)=>{
    let prior:RunDataReader|undefined;
    const read=()=>{
      signal.throwIfAborted();
      return prior??=threads.history(target,{kind:'through',entryId},signal).runData(namespace);
    };
    return {get:(key:string,id:string)=>read().get(key,id),page:query=>read().page(query)};
  };
}

type FormalRequest=Extract<Request,{mode:'run'}>&{observer:RunObserver};
type TemporaryCall=Exclude<Request,{mode:'run'}>&{observer:ProgressObserver};
type Task=FormalRequest|TemporaryCall;
type Active={target:ThreadRef;controller:AbortController};
export function tasks(s:Services,reg:Registry){
  const active=new Map<string,Active>();
  const pending=new Map<AbortController,Promise<RunOutcome|Reply>>();
  let closing=false;

  async function perform(task:Task,target:Target|undefined,connection:AbortSignal,controller:AbortController,
    authorize:()=>void,origin?:Origin):Promise<RunOutcome|Reply>{
    connection.throwIfAborted();
    authorize();
    const request=initialize(task,s.threads.tip,target,origin,s.capture);
    const {meta,choice,req,thread,throughRunId}=request;
    const {mode,executionId}=meta;
    const signal=req.timeoutMs?AbortSignal.any([controller.signal,AbortSignal.timeout(req.timeoutMs)]):controller.signal;
    const disconnect=()=>controller.abort();
    const providers=reg.acquire([],mode);
    const lifecycle=execution(request,providers,signal);
    const {trace,initial,hooks}=lifecycle;
    let lease:WriteLease|undefined,accepted=false;
    let result:RunOutcome|Reply|undefined,failure:unknown;
    let versions:Record<string,string|number>={};
    const release=()=>{
      connection.removeEventListener('abort',disconnect);
      active.delete(executionId);
      lease?.release();
      lease=undefined;
    };
    connection.addEventListener('abort',disconnect,{once:true});
    try{
      if(connection.aborted)disconnect();
      signal.throwIfAborted();
      if(meta.mode==='run')lease=s.threads.acquire(meta.target,executionId,signal);
      const history=lease?.history??(thread?s.threads.history(thread,{kind:'latest'},signal):undefined);
      if(lease)lifecycle.options.data=lease.hookData;
      else if(thread&&history)lifecycle.options.data=temporaryData(s.threads,thread,history.target.throughEntryId);
      const needsWorld=mode!=='complete'||providers.bound.size>0||('plugins' in req&&req.plugins?.length);
      const world=needsWorld&&target&&s.world?
        bindWorld(s,target.sessionId,thread?.threadId,throughRunId,mode==='run'):undefined;
      if(world)lifecycle.options.access=world.access;
      lifecycle.start();

      const definition=meta.mode==='complete'?undefined:s.resolve(meta.agentId,initial?changes=>initial.put('catalog',changes):undefined);
      if(definition)trace?.update({agentName:definition.name});
      const source=selectExecution(s,providers,target,definition?{definition}:{plugins:'plugins' in req?req.plugins??[]:[]},initial);
      const selected=await bind(source,target,{mode,executionId,signal,...thread&&{threadId:thread.threadId},...world?.access},
        'input' in req?req.input:undefined,history,lease?.runData??history?.runData,initial);
      versions=selected.versions;
      const model=await s.bindText(choice.id,signal);
      const check=()=>{
        selected.check();
        // An admitted run belongs to its server-side lease and survives a disconnected component.
        if(!accepted){authorize();origin?.verify();}
      };
      check();
      initial?.put('selection',{choice,...thread&&{threadId:thread.threadId},...definition&&{agentId:definition.id},
        providers:selected.providers.map(p=>p.provider),model:model.id});
      initial?.end();
      const resources={model,signal,hooks,check,...trace&&{trace},options:choice.options,
        providers:selected.providers,builtinTools:selected.builtinTools};
      const observer:ProgressObserver={...task.observer,
        usage:usage=>{lifecycle.usage(usage);task.observer.usage?.(usage);},
        finished:reason=>{lifecycle.finished(reason);task.observer.finished?.(reason);}};
      if(meta.mode==='complete'&&'messages' in req){
        result=await complete({...resources,meta,messages:req.messages},observer);
      }else if(meta.mode==='execute'&&definition&&'input' in req){
        result=await execute({...resources,meta,definition,input:req.input,...history&&{history}},observer);
      }else if(meta.mode==='run'&&task.mode==='run'&&lease&&definition&&'input' in req){
        const formal=recording(s,meta,req.input,lease,providers,model);
        result=await run({...resources,meta,definition,input:req.input,history:lease.history,record:formal.record},{
          ...observer,
          accepted(receipt){
            accepted=true;
            connection.removeEventListener('abort',disconnect);
            active.set(executionId,{target:meta.target,controller});
            world?.admitted(receipt.runId);
            lifecycle.accepted(receipt);
            formal.created(receipt);
            if(!connection.aborted)task.observer.accepted(receipt);
          },
          summarizing:()=>formal.event('run.summarizing'),
          compact(value){
            formal.event('run.summarized',{entryId:value.entryId});
            if(!connection.aborted)task.observer.compact?.(value);
          },
          delta(value){if(!connection.aborted)task.observer.delta?.(value);},
        });
        if(result.status==='completed'){
          const through=lease.history.target.throughEntryId;
          lifecycle.options.data=(namespace,_,lifetime)=>
            s.threads.runData(meta.target,executionId,namespace).withHistory(through,lifetime);
        }
        release();
        formal.settled(result);
      }else throw Error('INVALID_EXECUTION');
      return result;
    }catch(error){
      failure=!accepted&&signal.aborted?Error('CANCELLED'):error;
      if(accepted)publish(s,'storage.error',{...thread,runId:executionId,errorCode:'SETTLEMENT_FAILED'});
      throw failure;
    }finally{
      release();
      try{lifecycle.finish(result,versions,failure);}finally{providers.release();}
    }
  }

  function calls(getTarget?:()=>Target,authorize:()=>void=()=>{}){
    function start(task:FormalRequest,connection?:AbortSignal,origin?:Origin):Promise<RunOutcome>;
    function start(task:TemporaryCall,connection?:AbortSignal,origin?:Origin):Promise<Reply>;
    async function start(task:Task,connection=new AbortController().signal,origin?:Origin){
      if(closing)throw Error('SHUTDOWN');
      const controller=new AbortController();
      const job=perform(task,getTarget?.(),connection,controller,authorize,origin);
      pending.set(controller,job);
      try{return await job;}finally{pending.delete(controller);}
    }
    return {
      run:(input:RunRequest,observer:RunObserver,connection?:AbortSignal,origin?:Origin)=>
        start({mode:'run',input,observer},connection,origin),
      execute:(input:TemporaryRequest,observer:ProgressObserver={},connection?:AbortSignal,origin?:Origin)=>
        start({mode:'execute',input,observer},connection,origin),
      complete:(input:DirectRequest,observer:ProgressObserver={},connection?:AbortSignal,origin?:Origin)=>
        start({mode:'complete',input,observer},connection,origin),
    };
  }
  return {calls,busy:()=>pending.size>0,
    async stop(sessionId:string,threadId:string,runId:string){
      const item=active.get(runId);
      if(!item||item.target.sessionId!==sessionId||item.target.threadId!==threadId)throw Error('RUN_NOT_ACTIVE');
      if(s.threads.markStopping(item.target,runId))item.controller.abort();
    },
    async close(){
      closing=true;
      for(const controller of pending.keys())controller.abort();
      await Promise.allSettled(pending.values());
    },
  };
}
