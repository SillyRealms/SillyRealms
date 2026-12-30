import {useMemo} from 'react';
import type {CapabilityAPI} from './types.js';
import {useInvoke,params} from './invoke.js';

export function useSRCapabilityAPI(){
  const invoke=useInvoke();
  return useMemo<CapabilityAPI>(()=>({
    generateImages:(req,opts)=>invoke('media.image',params(req,opts),opts),tts:(req,opts)=>invoke('media.tts',params(req,opts),opts),
  }),[invoke]);
}
