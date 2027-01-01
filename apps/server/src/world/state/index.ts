import {z} from 'zod';
import {StateValidationError} from './schema/definition.js';
import type {WorldStore} from '../store/index.js';
import type {StateUpdate,StateWriteResult,StateEvent,StateQueryRow} from './types.js';
import {parseStatePath,prepareStatePatch,readSnapshotPath} from './paths.js';

import {latestRunSnapshotRequest,previousRunSnapshotRequest,stateTarget,stateWriteTarget} from '@sillyrealms/contracts/world';
import {runState,type RunStorage,type Window} from './run.js';

const queryRequest=z.strictObject({target:stateTarget,paths:z.array(z.string()).optional()});
const changeRequest=z.strictObject({target:stateWriteTarget,updates:z.array(z.strictObject({path:z.string(),value:z.custom<StateUpdate['value']>(v=>z.json().safeParse(v).success)}))});
type Target=string|{worldId:string};
type Notify=(target:{worldId:string;sessionId?:string},event:StateEvent)=>unknown;
export function createState(store:WorldStore,notify?:Notify,threads?:RunStorage) {
  const {saves,transaction}=store;
  const runs=runState(store,threads,(sessionId,worldId,data)=>{
    const failed=()=>console.error({code:'STATE_OBSERVER_FAILED'});
    try {void Promise.resolve(notify?.({sessionId,worldId},{event:'state.changed',data})).catch(failed);}catch{failed();}
  });
  function query(sessionId:Target,request:unknown,window?:Window):StateQueryRow[]{
    const {target,paths}=queryRequest.parse(request);
    const {scope}=target;
    const parsed=paths?.map(p=>parseStatePath(p,scope));
    const snapshot=target.scope==='run'?runs.read(sessionId,target,window):
      saves.state(sessionId,target.scope,parsed?.map(p=>p[0])).snapshot;
    if(!paths||!parsed) return Object.entries(snapshot).map(([path,value])=>({path,value}));
    return paths.map((path,i)=>{
      const value=readSnapshotPath(snapshot,parsed[i]!,()=>{throw new StateValidationError('INVALID_STATE_PATH',scope,path);});
      return value===undefined?{path}:{path,value};
    });
  }
  function update(sessionId:Target,request:unknown,window?:Window):StateWriteResult[] {
    const {target,updates}=changeRequest.parse(request);
    if(target.scope==='run')return runs.write(sessionId,target,updates,window);
    const {scope}=target;
    saves.resolve(sessionId,scope);
    return updates.map((change):StateWriteResult=>{
      const {path,value}=change;
      try {
        const worldId=transaction(()=>{
          const [root]=parseStatePath(path,scope);
          const {snapshot,worldId}=saves.state(sessionId,scope,[root]);
          const patch=prepareStatePatch(snapshot,saves.definition(worldId,scope,root),scope,change);
          if(!patch.changed) return null;
          saves.write(sessionId,worldId,scope,root,patch.snapshot[root]!);
          return worldId;
        });
        if(worldId && notify) {
          const failed=()=>console.error({code:'STATE_OBSERVER_FAILED'});
          try {void Promise.resolve(notify({worldId,...typeof sessionId==='string'&&{sessionId}},{event:'state.changed',data:{scope,path,value}})).catch(failed);}catch{failed();}
        }
        return {path,scope,success:true,errorCode:null,errorMessage:''};
      } catch(error) {
        if(!(error instanceof StateValidationError)) throw error;
        return {path,scope,success:false,errorCode:error.code,errorMessage:error.message,stateScope:error.scope,statePath:error.path,
          ...(error.rulePath && {rulePath:error.rulePath})};
      }
    });
  }
  function latestRunSnapshot(sessionId:string,request:unknown={},window?:Window){
    return runs.readSnapshot(sessionId,latestRunSnapshotRequest.parse(request),window);
  }
  function previousRunSnapshot(sessionId:string,request:unknown,window?:Window){
    const {threadId,runId}=previousRunSnapshotRequest.parse(request);
    return runs.readSnapshot(sessionId,{threadId,before:runId},window);
  }
  return {query,update,latestRunSnapshot,previousRunSnapshot};
}

export function stateNotifications(store:Pick<WorldStore,'saves'>,deliver:(id:string,name:string,data:StateEvent['data'])=>void):Notify {
  return ({sessionId,worldId},event)=>{
    const targets=event.data.scope==='global'?store.saves.ids(worldId):sessionId?[sessionId]:[];
    for(const id of targets)deliver(id,event.event,event.data);
  };
}
