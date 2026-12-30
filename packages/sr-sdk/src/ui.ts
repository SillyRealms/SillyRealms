import {providerKey} from '@sillyrealms/contracts/plugin';
import {useContext,useMemo,useSyncExternalStore} from 'react';
import {RevealContext,useOwner,useRuntime} from './runtime.js';
import type {SRUI} from './types.js';

export function useSRLocale(){
  const runtime=useRuntime();
  return useSyncExternalStore(runtime.uiWatch,()=>runtime.locale);
}
export function useSRUI():SRUI{
  const owner=useOwner();
  const reveal=useContext(RevealContext);
  return useMemo<SRUI>(()=>({
    reveal(id){
      if(owner.providerType==='platform'||owner.signal.aborted||typeof id!=='string'||!id)return 'unavailable';
      return reveal(owner,id);
    },
  }),[owner,reveal]);
}
export function useSRUIState<T>(key:string,initial:T):readonly [T,(value:T|((prev:T)=>T))=>void]{
  const runtime=useRuntime(),owner=useOwner(),{signal}=owner;
  const id=owner.providerType==='platform'?'platform':providerKey(owner);
  const read=()=>runtime.getUI(id,key,initial) as T;
  const state=useSyncExternalStore(runtime.uiWatch,read);
  return [state,v=>!signal.aborted&&runtime.setUI(id,key,typeof v==='function'?(v as (prev:T)=>T)(read()):v)];
}
