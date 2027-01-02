import {z} from 'zod';
import {isProviderRef,type ProviderRef,type ToolProvider} from './plugin.js';
export type {ToolProvider} from './plugin.js';
import type {Json,JsonObject} from './stage.js';
import type {ImageResult,TtsResult} from './media.js';
import type {AgentCaller} from './hooks.js';
import {delta,recordedTool,usage} from './progress.js';
export type ThreadTarget = { threadId?: string }
export type PageQuery = { cursor?: string, limit?: number }
export type ThreadRef = { id: string }
export type ContextItem = {entryId:string;runId:string;timestamp:number;provider:ProviderRef;key:string;title:string}
export type ContextToolItem = Pick<ContextItem,'entryId'|'runId'|'timestamp'> & {
  provider:ToolProvider & ProviderRef;key?:never;title?:never
}
export type ContextEntries = {threadId:string;throughEntryId:string|null;items:(ContextItem|ContextToolItem)[]}
export type ContextList = ContextEntries & {providerNames:(ProviderRef & {name:string})[]}
export type ContextDetail = {entryId:string;title:string|null;detail?:string;content:string;provider?:ToolProvider}
export type Message = { id: string, content: string, timestamp: number } & (
  | { role: 'user', status: 'complete' }
  | { role: 'assistant', status: 'streaming' | 'complete' | 'partial', reasoning_content?: string }
)
export type ToolView = {
  assistantEntryId: string, toolCallId: string, assistantSeq: number
  order: number, afterMessageId: string, label: string
} & ({ status: 'running' } | {
  status: 'success' | 'failed' | 'interrupted', resultEntryId: string
})
export type BudgetFailure = {
  phase: 'initial' | 'continuation', kind: 'fixed' | 'boundary' | 'summary'
  excessTokens: number, estimatedInput: number, inputLimit: number, fixedTokens: number
  nodes: readonly { name: string, tokens: number }[]
}
export type ThreadUsage = RunUsage & {
  latestRunUsage: RunUsage | null
  latestContext?: {
    inputTokens: number | null, maxContextTokens: number, maxOutputTokens: number
    // Older checkpoints only stored the input count and model limits.
    outputTokens?: number | null, cacheReadTokens?: number | null
    cacheWriteTokens?: number | null, totalTokens?: number | null
  } | null
  budgetFailure?: BudgetFailure
}
export type RunSettlement =
  | { status: 'completed', stopReason: null }
  | { status: 'stopped', stopReason: string }
export type RunView = {
  id: string, threadId: string, agentId: string, createdAt: number
  messages: readonly Message[], tools: readonly ToolView[], usage: RunUsage
  budgetFailure?: BudgetFailure
} & (
  | { status: 'running' | 'stopping', stopReason: null, finishedAt: null }
  | (RunSettlement & { finishedAt: number })
)
export type RunPage = {
  items: readonly RunView[], nextCursor: string | null, hasMore: boolean
  tipEntryId: string | null, activeRunId: string | null
}
export type RunDeletion = {
  /** 被删除轮次所属的线程 */
  threadId: string
  /** 已删除的尾轮 ID */
  deletedRunId: string
  /** 删除后的最新轮次 ID，没有剩余轮次时为 null */
  latestRunId: string | null
  /** 删除后的线程尾条目 ID，空线程为 null */
  tipEntryId: string | null
}
export type RunDeleted = RunDeletion & {
  /** 删除发生的存档 ID */
  sessionId: string
  /** 删除提交时间，Unix 毫秒 */
  timestamp: number
}
export type RunDataKey = ThreadTarget & { runId: string, key: string }
export type RunDataPage = { items: readonly (RunDataRow & {runId:string})[], nextCursor:string|null }
export type RunDataRow = { key: string, value: Json, version: number }
export type RunUsage = {
  /** 已知输入 Token，已包含缓存读写 */
  inputTokens: number
  /** 已知输出 Token，已包含推理消耗 */
  outputTokens: number
  /** 从缓存读取的输入 Token */
  cacheReadTokens: number
  /** 写入缓存的输入 Token */
  cacheWriteTokens: number
  /** inputTokens + outputTokens，缓存不再累加 */
  totalTokens: number
  /** 用量数据是否完整，缺报时为 false，已知值仍保留 */
  complete: boolean
}
export type ThreadEvent = { sessionId: string, threadId: string }
export type RunEvent = ThreadEvent & {
  runId: string, timestamp: number, provider: string | null, model: string | null
}
export type Saved = RunEvent & { savedMessageIds: readonly string[], tipEntryId: string }
export type Delta = {
  messageId: string, offset: number, reasoningOffset?: number
  status: 'streaming' | 'complete' | 'partial'
  messages: readonly [{
    role: 'assistant'
    delta: { content: string, reasoning_content?: string }
    snapshot?: { content: string, reasoning_content?: string }
  }]
}
export type MediaBase = {
  sessionId: string, invocationId: string, componentId: string, seq: number, timestamp: number
}
export type MediaEvents<Op extends 'image' | 'tts', Result> = {
  [E in `${Op}.created`]: MediaBase
} & {
  [E in `${Op}.persisted`]: MediaBase & { assets: readonly string[] }
} & {
  [E in `${Op}.completed`]: MediaBase & { result: Result }
} & {
  [E in `${Op}.stopped`]: MediaBase & { reason: string, code: string }
}
export type MediaEventData = MediaEvents<'image', Omit<ImageResult['result'],'details'>> & MediaEvents<'tts', TtsResult['result']>
export type SessionEventData = {
  'session.configuration.updated': { sessionId: string }
  'thread.created': ThreadEvent
  'thread.deleted': ThreadEvent
  'agent.started': z.infer<typeof agentStarted>
  'agent.finished': z.infer<typeof agentFinished>
  'run.deleted': RunDeleted
  'run.created': RunEvent & {
    agentId:string, tipEntryId: string, messages: readonly [Extract<Message, {role:'user'}>]
  }
  'run.compacting': RunEvent
  'run.compacted': RunEvent & { entryId: string }
  'run.delta': RunEvent & Delta
  'run.tool': RunEvent & { tool: ToolView }
  'run.usage': RunEvent & { usage: RunUsage }
  'run.settled': Saved & RunSettlement
  'run.settlement_failed': ThreadEvent & { runId: string, errorCode: string }
  'state.changed': import('./world.js').StateChange
}
export type PlatformEvent<K extends keyof SessionEventData = keyof SessionEventData> = {
  [N in K]: Readonly<{ provider:null, event:N, data:Readonly<SessionEventData[N]> }>
}[K]

export type MediaEvent<K extends keyof MediaEventData = keyof MediaEventData> = {
  [N in K]: Readonly<{provider:ProviderRef;event:N;data:Readonly<MediaEventData[N]>}>
}[K]
export type HookEvent<K extends string = string> = Readonly<{
  provider:ProviderRef
  event:K
  data:Readonly<{sessionId:string;threadId?:string|undefined;runId?:string|undefined;timestamp:number;payload:JsonObject}>
}>
export type ProviderEvent<K extends string = string> = HookEvent<K> | MediaEvent<Extract<keyof MediaEventData,K>>
export type SessionEvent<K extends string = string> = PlatformEvent<Extract<keyof SessionEventData,K>> | ProviderEvent<K>

const key=z.string().min(1),count=z.int().nonnegative();
export const toolDetailQuery=z.strictObject({assistantEntryId:key,resultEntryId:key,toolCallId:key});
export type ToolDetailQuery=z.infer<typeof toolDetailQuery>;
export type ToolDetail={
  toolCallId:string;
  arguments:JsonObject;
  content:{type:'text';text:string}[];
  provider:ToolProvider;
};
export const eventName=z.string().regex(/^[a-z][a-z0-9_-]*(\.[a-z][a-z0-9_-]*)*$/);
export const eventProvider=z.custom<ProviderRef>(isProviderRef);
const provider=eventProvider.nullable();
export const eventEnvelope=z.strictObject({provider,event:eventName,data:z.unknown()});
const names=z.array(eventName).nonempty();
export const eventFilter=z.strictObject({provider:provider.optional(),events:names.optional()});
const payload=z.record(z.string(),z.json());
const controlEvents=new Set(['session.event','session.deleted','plugins.changed','world.changed','trace.changed']);
export const hookEmission=z.strictObject({event:eventName.refine(name=>!controlEvents.has(name)),data:payload});
const providerData=z.strictObject({sessionId:key,threadId:key.optional(),runId:key.optional(),timestamp:count,payload})
  .refine(v=>v.runId===undefined||v.threadId!==undefined);

const thread=z.strictObject({sessionId:key,threadId:key});
const run=thread.extend({runId:key,timestamp:count,provider:key.nullable(),model:key.nullable()});
const saved=run.extend({savedMessageIds:z.array(key),tipEntryId:key});
const message=z.strictObject({id:key,timestamp:count,content:z.string(),role:z.literal('user'),status:z.literal('complete')});
const caller=z.union([
  z.strictObject({type:z.literal('platform')}),
  z.strictObject({type:z.enum(['plugin','world']),id:key,componentId:key}),
]) satisfies z.ZodType<AgentCaller>;
const execution=z.strictObject({executionId:key,sessionId:key,timestamp:count,caller});
const preset=execution.extend({threadId:key,agentId:key});
const formal=preset.extend({mode:z.literal('run')});
const temporary=preset.extend({mode:z.literal('execute')});
const direct=execution.extend({mode:z.literal('complete'),agentId:z.null()});
const status=z.enum(['completed','failed','cancelled']);
const agentStarted=z.discriminatedUnion('mode',[formal,temporary,direct]);
const agentFinished=z.union([
  formal.extend({status:z.literal('completed'),runId:key}),
  formal.extend({status:z.enum(['failed','cancelled']),runId:key.optional()}),
  temporary.extend({status}),direct.extend({status}),
]);
import {stateChange} from './world.js';
const schemas={
  'session.configuration.updated':z.strictObject({sessionId:key}),
  'thread.created':thread,'thread.deleted':thread,
  'agent.started':agentStarted,'agent.finished':agentFinished,
  'run.deleted':thread.extend({deletedRunId:key,latestRunId:key.nullable(),tipEntryId:key.nullable(),timestamp:count}),
  'run.created':run.extend({agentId:key,tipEntryId:key,messages:z.tuple([message])}),
  'run.compacting':run,'run.compacted':run.extend({entryId:key}),
  'run.delta':delta.safeExtend(run.shape),
  'run.tool':run.extend({tool:recordedTool}),
  'run.usage':run.extend({usage}),
  'run.settled':z.discriminatedUnion('status',[
    saved.extend({status:z.literal('completed'),stopReason:z.null()}),
    saved.extend({status:z.literal('stopped'),stopReason:key}),
  ]),
  'run.settlement_failed':thread.extend({runId:key,errorCode:key}),
  'state.changed':stateChange,
};
const mediaBase=z.strictObject({sessionId:key,invocationId:key,componentId:key,seq:count,timestamp:count});
const phases={
  created:mediaBase,persisted:mediaBase.extend({assets:z.array(key).nonempty()}),
  stopped:mediaBase.extend({reason:key,code:key}),
  image:mediaBase.extend({result:z.strictObject({images:z.array(key).nonempty(),text:z.string().optional()})}),
  tts:mediaBase.extend({result:z.strictObject({audio:key})}),
};
export function mediaEvent(provider:ProviderRef,event:string,raw:unknown):MediaEvent {
  const match=/^(tts|image)\.(created|persisted|completed|stopped)$/.exec(event);
  if(!match)throw Error('UNKNOWN_EVENT');
  const phase=match[2]==='completed'?match[1]:match[2];
  const data=phases[phase as keyof typeof phases].parse(raw);
  if(!isProviderRef(provider))throw Error('EVENT_OWNER');
  return {provider,event,data} as MediaEvent;
}
export function readPlatformEvent(event:string,raw:unknown,sessionId:string):PlatformEvent {
  if(!Object.hasOwn(schemas,event))throw Error('UNKNOWN_EVENT');
  const data=schemas[event as keyof typeof schemas].parse(raw);
  if('sessionId' in data&&data.sessionId!==sessionId)throw Error('EVENT_TARGET');
  return {provider:null,event,data} as PlatformEvent;
}
export function readSessionEvent(raw:unknown,sessionId:string):SessionEvent {
  const {provider,event,data}=eventEnvelope.parse(raw);
  if(provider===null)return readPlatformEvent(event,data,sessionId);
  // Only a host-issued media notice carries an invocation ID outside the payload.
  if(data&&typeof data==='object'&&Object.hasOwn(data,'invocationId')){
    const media=mediaEvent(provider,event,data);
    if(media.data.sessionId!==sessionId)throw Error('EVENT_TARGET');
    return media;
  }
  const value=providerData.parse(data);
  if(value.sessionId!==sessionId)throw Error('EVENT_TARGET');
  return {provider,event,data:value};
}
