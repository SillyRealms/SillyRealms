import {z} from 'zod';
import type {Delta,RunUsage,RunSettlement,ToolView} from './session-events.js';
import {delta,recordedTool,temporaryTool,usage} from './progress.js';

export type Accepted={sessionId:string,threadId:string,runId:string,userEntryId:string,tipEntryId:string}
export type AgentProgress<Id extends string | null = string | null> =
  | {event:'agent.delta',data:Delta}
  | {event:'agent.tool',data:{tool:Id extends string?ToolView:z.infer<typeof temporaryTool>}}
  | {event:'agent.usage',data:{usage:RunUsage}}
  | {event:'agent.compacting',data:Record<string,never>}
  | {event:'agent.compacted',data:{entryId:Id}}
export type AgentPhase=AgentProgress['event']
export type TextResult = { text: string, finishReason: 'stop' | 'length', usage: RunUsage }
export type RunResult = { runId: string, threadId: string, text: string, usage: RunUsage } & RunSettlement

const common={'agent.delta':delta,'agent.usage':z.strictObject({usage})};
const compacting=z.strictObject({});
const temporary={'agent.tool':z.strictObject({tool:temporaryTool}),...common};
const schemas={
  run:{...common,'agent.tool':z.strictObject({tool:recordedTool}),'agent.compacting':compacting,
    'agent.compacted':z.strictObject({entryId:z.string().min(1)})},
  execute:{...temporary,'agent.compacting':compacting,'agent.compacted':z.strictObject({entryId:z.null()})},
  complete:temporary,
};
export type CompleteProgress=Extract<AgentProgress<null>,{event:keyof typeof schemas.complete}>

export function readAgentProgress(event:string,raw:unknown,mode:keyof typeof schemas):AgentProgress{
  const phases:Partial<Record<AgentPhase,z.ZodType>>=schemas[mode];
  if(!Object.hasOwn(phases,event))throw Error('UNKNOWN_EVENT');
  const data=phases[event as AgentPhase]!.parse(raw);
  return {event,data} as AgentProgress;
}
