import {useMemo} from 'react';
import type {RunAPI} from './types.js';
import {useRuntime,useOwner} from './runtime.js';
import {useInvoke} from './invoke.js';
import {dataReader,type DataReader} from './run-data.js';

export function useSRRunAPI():RunAPI;
export function useSRRunAPI(target:{sessionId:string}):DataReader;
export function useSRRunAPI(target?:{sessionId:string}){
  const invoke=useInvoke(),runtime=useRuntime(),owner=useOwner();
  if(target!==undefined&&(!target||Object.keys(target).some(key=>key!=='sessionId')))throw Error('INVALID_REQUEST');
  const sessionId=target?.sessionId;
  if(runtime.session()){
    if(target!==undefined)throw Error('INVALID_REQUEST');
  }else if(owner.providerType!=='plugin'||!sessionId||typeof sessionId!=='string'||sessionId.trim()!==sessionId){
    throw Error('SESSION_REQUIRED');
  }
  return useMemo<RunAPI|DataReader>(()=>{
    const reader=dataReader(invoke,sessionId);
    if(sessionId!==undefined)return reader;
    return {
      ...reader,
      get:(target,o)=>invoke('runs.get',target,o),
      query:(q={},o)=>invoke('runs.query',q,o),
      stop:(target,o)=>invoke('runs.stop',target,o),
      deleteTail:(target,o)=>invoke('runs.deleteTail',target,o),
      setData:(input,o)=>invoke('runData.set',input,o),
      deleteData:(input,o)=>invoke('runData.delete',input,o),
    } satisfies RunAPI;
  },[invoke,sessionId]);
}
