import type {AgentProgress} from '@sillyrealms/contracts/stream';
import type {AgentControls,RunControls} from './types.js';
import {useRuntime} from './runtime.js';
import {useMemo} from 'react';
import type {AgentAPI} from './types.js';
import {useInvoke,params} from './invoke.js';

export function useSRAgentAPI(){
  const invoke=useInvoke();
  const runtime=useRuntime();
  function observe<Id extends string|null>(controls?:AgentControls<Id>){
    return (event:string,data:unknown)=>{
      try {
        if(event==='accepted')(controls as RunControls|undefined)?.onAccepted?.((data as {runId:string}).runId);
        else controls?.onEvent?.({event,data} as AgentProgress<Id>);
      }catch(e){runtime.report(e);}
    };
  }
  return useMemo<AgentAPI>(()=>({
    run:(req,opts)=>invoke('agent.run',params(req,opts),opts,observe(opts)),
    execute:(req,opts)=>invoke('agent.execute',params(req,opts),opts,observe(opts)),
    complete:(req,opts)=>invoke('agent.complete',params(req,opts),opts,observe(opts)),
  }),[invoke,runtime]);
}
