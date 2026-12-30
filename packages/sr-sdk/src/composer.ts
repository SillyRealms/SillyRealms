import {useMemo} from 'react';
import {useRuntime,useOwner} from './runtime.js';
import type {Composer} from './types.js';

export function useSRComposer(){
  const runtime=useRuntime(),{signal}=useOwner();
  if(!runtime.session())throw Error('SESSION_REQUIRED');
  return useMemo<Composer>(()=>({
    async setDraft(text){
      if(signal.aborted)return {ok:false,reason:'session_closed'};
      if(typeof text!=='string')throw Error('INVALID_DRAFT');
      if(text.length>100000)return {ok:false,reason:'draft_too_long'};
      runtime.edit(text);return {ok:true};
    },
    offerPrediction(text){
      if(signal.aborted)return ()=>{};
      const off=runtime.offer(text);
      signal.addEventListener('abort',off,{once:true});
      return ()=>{signal.removeEventListener('abort',off);off();};
    },
  }),[runtime,signal]);
}
