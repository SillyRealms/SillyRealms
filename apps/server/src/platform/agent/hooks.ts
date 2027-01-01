import type { RangeInfo,Committed } from './history.js';
import type { Phase,Usage } from './model.js';
import { freeze } from './values.js';

type ModelStep={requestIndex:number;phase:Phase;modelId:string};
export type Steps={
  beforeCompaction:RangeInfo & {trigger:'initial'|'continuation';budget:{estimatedInput:number;inputLimit:number;fixedTokens:number}};
  afterCompaction:RangeInfo & ({persisted:true;entryId:string}|{persisted:false;entryId:null});
  beforeModelRequest:ModelStep;
  afterModelRequest:ModelStep & {status:'success'|'failed'|'cancelled';usage?:Usage;errorCode?:string};
  messageCommitted:Committed;
};
export type ExecutionHooks={[K in keyof Steps]?:(param:Readonly<Steps[K]>)=>unknown};
export function notifier(hooks?:ExecutionHooks) {
  return <K extends keyof Steps>(name:K,param:Steps[K])=>{
    const failed=()=>console.error({code:'HOOK_FAILED',hook:name});
    try { const cb=hooks?.[name]; if(cb) void Promise.resolve(cb(freeze(structuredClone(param)))).catch(failed); }
    catch {failed();}
  };
}
export type Notify=ReturnType<typeof notifier>;
