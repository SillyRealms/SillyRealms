import {useMemo} from 'react';
import type {Method} from '@sillyrealms/contracts/frame';
import {useRuntime,useOwner} from './runtime.js';

export function useInvoke(){
  const runtime=useRuntime(),owner=useOwner();
  return useMemo(()=>function invoke<T>(method:Method,input:unknown,options?:{signal?:AbortSignal},progress?:(event:string,data:unknown)=>void){
    const signal=options?.signal?AbortSignal.any([owner.signal,options.signal]):owner.signal;
    if(signal.aborted)return Promise.reject(signal.reason);
    return runtime.invoke<T>(owner.scope,method,input,{signal,...progress&&{progress}});
  },[runtime,owner]);
}
export const params=(req:object,opts?:{timeoutMs?:number})=>({...req,...opts?.timeoutMs!==undefined&&{timeoutMs:opts.timeoutMs}});
