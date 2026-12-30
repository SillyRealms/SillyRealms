import {useMemo} from 'react';
import type {ThreadAPI} from './types.js';
import {useRuntime} from './runtime.js';
import {useInvoke} from './invoke.js';

export function useSRThreadAPI(){
  const invoke=useInvoke();
  if(!useRuntime().session())throw Error('SESSION_REQUIRED');
  return useMemo<ThreadAPI>(()=>({
    create:(t,o)=>invoke('threads.create',t,o),
    get:(id,o)=>invoke('threads.get',{id},o),
    list:(q={},o)=>invoke('threads.list',q,o),
    delete:(id,o)=>invoke('threads.delete',{id},o),
    usage:(t={},o)=>invoke('threads.usage',t,o),
  }),[invoke]);
}
