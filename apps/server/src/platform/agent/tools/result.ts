import type {Observation} from '@sillyrealms/contracts/observation';
import {z} from 'zod';
import type {ToolStatus} from '../history.js';
import type {ToolResult} from '../capabilities.js';
import {copyJson,cancellable,type JsonObject} from '../values.js';
import type {Binding} from './select.js';

const schema=z.strictObject({text:z.string(),data:z.record(z.string(),z.json()).optional()});
export type Result={finish?:(value:ToolResult)=>Result;status:ToolStatus;value:ToolResult};
export async function invokeTool({tool,ref}:Binding,id:string,raw:JsonObject,signal:AbortSignal,requestIndex:number,trace?:Observation,recent?:readonly JsonObject[]):Promise<Result>{
  const args=copyJson(raw);
  const step={toolRef:ref,requestIndex,toolCallId:id};
  signal.throwIfAborted();
  const node=trace?.begin('tool',{name:('builtin' in ref?'builtin':ref.providerId)+'.'+ref.name});
  node?.put('input',{...step,arguments:args});
  try {
    const value=copyJson(await cancellable(signal,()=>tool.execute(args,signal,id,recent)));
    schema.parse(value);
    tool.validateResult?.(value,args,recent);
    const finish=(value:ToolResult):Result=>{
      node?.put('result',{value});
      node?.end();
      return {status:'success',value};
    };
    return tool.compact?{status:'success',value,finish}:finish(value);
  } catch(error) {
    node?.fail(error,signal.aborted);
    const status=signal.aborted?'interrupted':'failed';
    return {status,value:{text:status==='failed'?'Tool execution failed.':'Tool execution interrupted.'}};
  }
}
