import type {BoundWorld,StateAPI,StateReader} from './world.js';
export type RunUsage=Readonly<{inputTokens:number;outputTokens:number;cacheReadTokens:number;cacheWriteTokens:number;totalTokens:number;complete:boolean}>;
import type {RunDeleted} from './session-events.js';
import type {RunDataRow,PluginDataAPI} from './plugin.js';
import type {Json,JsonObject} from './stage.js';
export const stepHookNames=['beforeCompaction','afterCompaction','beforeModelRequest','afterModelRequest',
  'beforeToolUse','afterToolUse'] as const;
export const hookNames=['userPromptSubmitted','runAccepted','messageCommitted',...stepHookNames,
  'runInterruptRequested','runSettled','runCompleted','runDeleted'] as const satisfies readonly (keyof HookInputs)[];
export type HookName=keyof HookInputs;
export type ScriptSignal=Readonly<{aborted:boolean;throwIfAborted():void}>;
export interface HookEvents {
  emit(input: {event:string;data:JsonObject}): Promise<void>
}
export type HookSession =
  | Readonly<{sessionId:string;events:HookEvents}>
  | Readonly<{sessionId?:undefined;events?:undefined}>
type HookStorage = Readonly<{pluginData:PluginDataAPI;runData:RunDataAPI}>
type Mode='run'|'execute'
export type HookContext<S=ScriptSignal,M extends Mode=Mode> = Readonly<{
  signal:S;sessionId:string;events:HookEvents;pluginData:PluginDataAPI;world:BoundWorld|null
}> & (M extends 'execute'?Readonly<{mode:'execute';runData:RunDataReader;state:StateReader}>:Readonly<{mode:'run';runData:RunDataAPI;state:StateAPI}>)
type Execution = Readonly<{
  executionId: string
  timestamp: number
  agentId: string
  sessionId?: string
  threadId?: string
}>
type Formal = Execution & { mode: 'run', sessionId: string, threadId: string }
type Committed = Formal & { runId: string }
type Step = Committed | (Execution & { mode: 'execute' })
type ModelStep = Step & {
  requestIndex: number
  phase: 'initial' | 'continuation' | 'compaction'
  modelId: string
}
type ToolStep = Step & {
  requestIndex: number
  toolRef: import('./plugin.js').UsedTool
  toolCallId: string
}
type RangeInfo = {
  coveredThroughEntryId: string | null
  firstKeptEntryId: string | null
  retainedInputEntryId?: string
}
export interface RunDataReader {
  get(query:{key:string;runId:string}):Promise<RunDataRow|null>;
  page(query:{key:string;cursor?:string;limit?:number}):Promise<{items:readonly (RunDataRow & {runId:string})[];cursor?:string}>;
}
export interface RunDataAPI extends RunDataReader {
  get(query:{key:string;runId?:string}):Promise<RunDataRow|null>;
  set(query:{key:string;value:Json;version?:number}):Promise<RunDataRow>;
  delete(query:{key:string;version?:number}):Promise<{deleted:boolean}>;
}
export type RunCompletedInput=Readonly<Committed & {userText:string;assistantText:string}>;
export type RunCompletedContext=HookStorage & Readonly<{
  sessionId:string;signal:ScriptSignal;events:HookEvents;world:BoundWorld|null;state:StateAPI;
  agent:{complete(input:{instruction:string}):Promise<{text:string;finishReason:'stop';usage:RunUsage}>};
}>;
export type RunDeletedInput=Readonly<RunDeleted>;
export type RunDeletedContext=Readonly<{world:BoundWorld|null;state:StateReader;sessionId:string;signal:ScriptSignal;pluginData:PluginDataAPI}>;
export type HookInputs = {
  runDeleted:RunDeletedInput
  runCompleted:RunCompletedInput
  userPromptSubmitted: Formal & { input: string }
  runAccepted: Committed & {
    contextIds: readonly string[], userEntryId: string, tipEntryId: string
  }
  messageCommitted: Committed & { entryId: string } & (
    | { role: 'user', status: 'complete' }
    | { role: 'assistant', status: 'complete' | 'partial' }
    | { role: 'toolResult', status: 'success' | 'failed' | 'interrupted' }
  )
  beforeCompaction: Step & RangeInfo & {
    trigger: 'initial' | 'continuation'
    budget: { estimatedInput: number, inputLimit: number, fixedTokens: number }
  }
  afterCompaction: Step & RangeInfo & (
    | { persisted: true, entryId: string }
    | { persisted: false, entryId: null }
  )
  beforeModelRequest: ModelStep
  afterModelRequest: ModelStep & {
    status: 'success' | 'failed' | 'cancelled', usage?: RunUsage, errorCode?: string
  }
  beforeToolUse: ToolStep & { arguments: JsonObject }
  afterToolUse: ToolStep & {
    status: 'success' | 'failed' | 'interrupted', summary?: string, errorCode?: string
  }
  runInterruptRequested: Committed
  runSettled: Committed & {
    throughEntryId: string, throughSeq: number, usage: RunUsage
    versions: Readonly<Record<string, string | number>>
  } & (
    | { status: 'completed', stopReason: null }
    | { status: 'stopped', stopReason: string }
  )
}
export type NotificationHooks<C> = {
  [K in Exclude<keyof HookInputs,'runCompleted'|'runDeleted'>]?: (input:Readonly<HookInputs[K]>,ctx:C)=>unknown
}
export type LifecycleHooks<S=ScriptSignal> = {
  [K in Exclude<keyof HookInputs,'runCompleted'|'runDeleted'>]?:
    (input:Readonly<HookInputs[K]>,ctx:HookContext<S,HookInputs[K]['mode']>)=>unknown
} & {
  runDeleted?: (input:RunDeletedInput,ctx:RunDeletedContext)=>unknown
  runCompleted?: (input:RunCompletedInput,ctx:RunCompletedContext)=>unknown
}
