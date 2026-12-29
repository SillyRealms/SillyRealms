import type {Observation} from '@sillyrealms/contracts/observation';
import {z} from 'zod';
import type {ToolStatus} from '../history.js';
import type {Notify} from '../hooks.js';
import type {ToolResult} from '../capabilities.js';
import {copyJson,cancellable,type JsonObject} from '../values.js';
import type {Binding} from './select.js';

import {isReference} from '@sillyrealms/contracts/plugin';
const schema=z.strictObject({text:z.string(),data:z.record(z.string(),z.json()).optional(),summary:z.string().optional(),
  references:z.array(z.custom(isReference)).optional()});
const displaySchema=z.strictObject({label:z.string(),summary:z.string()});
export type Result={finish?:(value:ToolResult)=>Result;status:ToolStatus;value:ToolResult;display?:{label:string;summary:string}};
export async function invokeTool({tool,ref}:Binding,id:string,raw:JsonObject,signal:AbortSignal,requestIndex:number,notify:Notify,trace?:Observation):Promise<Result>{
  const args=copyJson(raw);
  const step={toolRef:ref,requestIndex,toolCallId:id};
  signal.throwIfAborted();
  notify('beforeToolUse',{...step,arguments:args});
  const node=trace?.begin('tool',{name:('builtin' in ref?'builtin':ref.providerId)+'.'+ref.name});
  node?.put('input',{...step,arguments:args});
  try {
    const value=copyJson(await cancellable(signal,()=>tool.execute(args,signal,id)));
    schema.parse(value);
    tool.validateResult?.(value,args);
    const finish=(value:ToolResult):Result=>{
      let display;
      try {if(tool.display) display=displaySchema.parse(copyJson(tool.display(value)));} catch { /* generic presentation */ }
      node?.put('result',{value,display});
      node?.end();
      notify('afterToolUse',{...step,status:'success',...(value.summary && {summary:value.summary})});
      return {status:'success',value,...(display && {display})};
    };
    return tool.compact?{status:'success',value,finish}:finish(value);
  } catch(error) {
    node?.fail(error,signal.aborted);
    const status=signal.aborted?'interrupted':'failed';
    notify('afterToolUse',{...step,status,errorCode:'TOOL_FAILED'});
    return {status,value:{text:status==='failed'?'Tool execution failed.':'Tool execution interrupted.'}};
  }
}
