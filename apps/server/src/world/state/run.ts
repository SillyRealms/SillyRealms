import {isDeepStrictEqual} from 'node:util';
import type {RunSnapshot} from '@sillyrealms/contracts/world';
import type {Threads} from '../../platform/threads/index.js';
import type {WorldStore} from '../store/index.js';
import {StateValidationError} from './schema/definition.js';
import {runKey,runNamespace,snapshot,type Values} from './schema/run.js';
import {parseStatePath,prepareStatePatch,readSnapshotPath} from './paths.js';
import type {StateEvent,StateUpdate,StateWriteResult} from './types.js';

export type RunStorage=Pick<Threads,'effectiveRunData'|'runData'>;
export type Window={threadId:string;throughRunId:string|null};
type Target={threadId?:string|undefined;runId?:string|undefined};
type ReadTarget=Target|{threadId?:string|undefined;before:string};
type Owner=string|{worldId:string};
type Notify=(sessionId:string,worldId:string,data:StateEvent['data'])=>void;

export function runState({saves,projection,transaction}:WorldStore,threads:RunStorage|undefined,notify:Notify){
  function load(sessionId:Owner,target:ReadTarget,window?:Window){
    if(typeof sessionId!=='string'||!threads)throw Error('SESSION_REQUIRED');
    const threadId=target.threadId??window?.threadId??'main';
    if(window&&threadId!==window.threadId)throw Error('INVALID_RUN');
    const thread={sessionId,threadId};
    const worldId=saves.resolve(sessionId,'session');
    const range='before' in target?{before:target.before}:{through:target.runId};
    const row=threads.effectiveRunData(thread,runNamespace,runKey,range,window?.throughRunId);
    const fields=projection.definitions(worldId,'run');
    return {worldId,thread,fields,row,values:row?snapshot(row.value,fields):{}};
  }
  function readSnapshot(owner:string,target:ReadTarget,window?:Window):RunSnapshot|null{
    return transaction(()=>{
      const {thread,row,values}=load(owner,target,window);
      return row?{threadId:thread.threadId,runId:row.runId,version:row.version,values}:null;
    });
  }
  function write(owner:Owner,target:Target & {runId:string},updates:StateUpdate[],window?:Window):StateWriteResult[]{
    const {runId}=target;
    try {
      transaction(()=>{
        const {thread,worldId,fields,values,row}=load(owner,target,window);
        if(!updates.length)return;
        if(!fields.length)throw new StateValidationError('STATE_NOT_FOUND','run');
        let next:Values=values;
        if(!row){
          // A thread with no baseline may only be initialized with all roots.
          next=snapshot({values:Object.fromEntries(updates.map(u=>[u.path,u.value]))},fields);
        }else{
          for(const update of updates){
            const parts=parseStatePath(update.path,'run');
            const invalid=():never=>{throw new StateValidationError('INVALID_STATE_PATH','run',update.path);};
            if(readSnapshotPath(next,parts,invalid)===undefined)invalid();
            next=prepareStatePatch(next,{run:fields},'run',update).snapshot;
          }
        }
        if(row?.runId===runId&&isDeepStrictEqual(next,values))return;
        threads!.runData(thread,runId,runNamespace).set(runKey,{values:next},row?.runId===runId?row.version:0);
        return {thread,worldId,next,values};
      },result=>{
        if(!result)return;
        const {thread,worldId,next,values}=result;
        for(const [path,value] of Object.entries(next))if(!isDeepStrictEqual(values[path],value))
          notify(thread.sessionId,worldId,{scope:'run',threadId:thread.threadId,runId,path,value});
      });
      return updates.map(({path})=>({scope:'run',path,success:true,errorCode:null,errorMessage:''}));
    }catch(error){
      if(!(error instanceof StateValidationError))throw error;
      return updates.map(({path})=>({scope:'run',path,success:false,errorCode:error.code,errorMessage:error.message,
        stateScope:'run',statePath:error.path,...error.rulePath&&{rulePath:error.rulePath}}));
    }
  }
  return {read:(owner:Owner,target:Target,window?:Window)=>load(owner,target,window).values,readSnapshot,write};
}
