import type {AgentProgress} from '@sillyrealms/contracts/stream';
import type {AgentAPI,RunControls} from './types.js';
import {useRuntime} from './runtime.js';
import {useMemo} from 'react';
import {useInvoke,params} from './invoke.js';

export function useSRAgentAPI(){
  const invoke=useInvoke();
  const runtime=useRuntime();
  function observe<P extends AgentProgress>(controls?:Pick<RunControls,'onAccepted'> & {onEvent?(e:P):void}){
    return (event:string,data:unknown)=>{
      try {
        if(event==='accepted')controls?.onAccepted?.((data as {runId:string}).runId);
        else controls?.onEvent?.({event,data} as P);
      }catch(e){runtime.report(e);}
    };
  }
  return useMemo<AgentAPI>(()=>({
    run:(req,opts)=>invoke('agent.run',params(req,opts),opts,observe(opts)),
    execute:(req,opts)=>invoke('agent.execute',params(req,opts),opts,observe(opts)),
    complete:(req,opts)=>invoke('agent.complete',params(req,opts),opts,observe(opts)),
  }),[invoke,runtime]);
}
