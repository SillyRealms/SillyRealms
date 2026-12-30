import {useMemo,useSyncExternalStore} from 'react';
import {sameProvider} from '@sillyrealms/contracts/plugin';
import {eventFilter} from '@sillyrealms/contracts/session-events';
import {useRuntime,useOwner} from './runtime.js';
import type {SessionEvents} from './types.js';

export function useSRSession(){
  const runtime=useRuntime();
  const view=useSyncExternalStore(runtime.watchSession,runtime.session);
  if(!view)throw Error('SESSION_REQUIRED');
  return view;
}
export function useSRSessionEvents(){
  const runtime=useRuntime(),{signal}=useOwner();
  if(!runtime.session())throw Error('SESSION_REQUIRED');
  return useMemo<SessionEvents>(()=>({
    subscribe(input:unknown,callback?:unknown){
      const single=typeof input==='function';
      const listener=single?input:callback;
      if(typeof listener!=='function'||single&&callback!==undefined)throw Error('INVALID_LISTENER');
      const filter=eventFilter.parse(single?{}:Array.isArray(input)?{provider:null,events:input}:input);
      const names=filter.events&&new Set(filter.events);
      if(signal.aborted)return ()=>{};
      const off=runtime.subscribe(e=>{
        if(filter.provider!==undefined&&(filter.provider&&e.provider?!sameProvider(filter.provider,e.provider):filter.provider!==e.provider))return;
        if(!names||names.has(e.event))listener(e);
      });
      signal.addEventListener('abort',off,{once:true});
      return ()=>{signal.removeEventListener('abort',off);off();};
    }
  }),[runtime,signal]);
}
