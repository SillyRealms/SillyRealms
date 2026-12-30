import {useSyncExternalStore} from 'react';
import {useRuntime} from './runtime.js';
import type {WorldView} from './types.js';

export function useSRWorld():WorldView;
export function useSRWorld(options:{optional:true}):WorldView|null;
export function useSRWorld(options?:{optional:true}){
  const runtime=useRuntime();
  const world=useSyncExternalStore(runtime.watchWorld,runtime.world);
  if(!world&&!options?.optional)throw Error('WORLD_UNAVAILABLE');
  return world??null;
}
