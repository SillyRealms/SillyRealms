import type {BoundWorld,StateAPI,StateReader} from './world.js';
import type {RunDeleted} from './session-events.js';
import type {RunDataRow,PluginDataAPI} from './plugin.js';
import type {Json,JsonObject} from './stage.js';

const modelHooks=['beforeModelRequest','afterModelRequest'] as const;
const agentHooks=['agentStarted','agentFinished'] as const;
const stepHookNames=[...modelHooks,'beforeCompaction','afterCompaction'] as const;
export const executionHookNames={
  run:[...agentHooks,'runAccepted','messageCommitted',...stepHookNames],
  execute:[...agentHooks,...stepHookNames],
  complete:[...agentHooks,...modelHooks],
} as const satisfies Record<AgentExecution['mode'], readonly ExecutionHook[]>;
export const hookNames=[...executionHookNames.run,'runDeleted'] as const satisfies readonly HookName[];

export type AgentCaller =
  /** 平台内部发起 */
  | Readonly<{ type: 'platform' }>
  | Readonly<{
      /** 发起请求的组件来源 */
      type: 'plugin' | 'world'
      /** 插件 ID 或世界安装 ID */
      id: string
      /** 真实绑定的组件 ID */
      componentId: string
    }>

export type AgentExecution = Readonly<{
  /** 平台生成的本次调用 ID，贯穿所有步骤 */
  executionId: string
  /** 调用方式 */
  mode: 'run' | 'execute' | 'complete'
  /** 真实发起方，与工具提供方和订阅者分开识别 */
  caller: AgentCaller
  /** 已授权的目标存档，无会话时省略 */
  sessionId?: string
  /** 有线程目标时提供，complete 始终省略 */
  threadId?: string
  /** 仅正式轮次受理成功后提供 */
  runId?: string
  /** run 和 execute 选择的预设 ID */
  agentId?: string
  /** 实际使用的公开模型配置 ID */
  modelConfigId: string
  /** 调用方标记，仅对匹配的发起来源可见 */
  tag?: string
}>

type HookEvent = Readonly<{
  /** 服务端产生本次通知的时间，Unix 毫秒 */
  timestamp: number
}>

export type RunUsage = Readonly<import('./session-events.js').RunUsage>

export type AgentStartedInput = HookEvent & Readonly<{
  /** 仅 run 提供本次提交的用户原文，此时尚未受理 */
  userText?: string
}>

export type AgentFinishedInput = HookEvent & Readonly<{
  /** 整次执行结果，含正式结算是否成功 */
  status: 'completed' | 'failed' | 'cancelled'
  /** 最终模型回复正常结束或达到输出上限，无最终回复时省略 */
  finishReason?: 'stop' | 'length'
  /** 可公开的错误码，如 CONTEXT_WINDOW_EXCEEDED */
  errorCode?: string
  /** 本次执行累计用量，含摘要和工具续调，无统计时省略 */
  usage?: RunUsage
  /** 仅正式成功时提供已提交的用户原文 */
  userText?: string
  /** 正式成功的公开回复，或仅发起插件实例可见的临时成功回复 */
  text?: string
  /** 正式结算提交后的线程尾条目 ID，可指向工具结果 */
  throughEntryId?: string
  /** 同一尾条目在线程内的序号，与轮次计数无关 */
  throughSeq?: number
  /** 本次绑定且提供修订号的扩展，按扩展 ID 查修订号 */
  versions?: Readonly<Record<string, string | number>>
}>

export type RunAcceptedInput = HookEvent & Readonly<{
  /** 受理时实际写入的上下文条目 ID，按写入顺序，可为空 */
  contextIds: readonly string[]
  /** 已提交的本轮用户消息条目 ID，未计入 contextIds */
  userEntryId: string
  /** 受理提交时的线程尾条目 ID，此时为 userEntryId */
  tipEntryId: string
}>

export type MessageCommittedInput = HookEvent & Readonly<{
  /** 本次实际写入的消息条目 ID，不含正文或工具参数 */
  entryId: string
}> & (
  // role 表示消息角色，status 只描述该条已提交消息的结果
  /** 用户消息已完整写入 */
  | Readonly<{ role: 'user', status: 'complete' }>
  /** 完整或部分回复 */
  | Readonly<{ role: 'assistant', status: 'complete' | 'partial' }>
  /** 工具结果 */
  | Readonly<{ role: 'toolResult', status: 'success' | 'failed' | 'interrupted' }>
)

export type RunDeletedInput = Readonly<RunDeleted>

export type BeforeModelRequestInput = HookEvent & Readonly<{
  /** 在本次执行内从 1 递增，摘要请求也计数 */
  requestIndex: number
  /** 主请求首调、工具续调、生成摘要 */
  phase: 'initial' | 'continuation' | 'compaction'
  /** 此次请求实际使用的模型 ID，配置 ID 见 ctx.execution.modelConfigId */
  modelId: string
}>

export type AfterModelRequestInput = BeforeModelRequestInput & Readonly<{
  /** 仅描述本次模型请求 */
  status: 'success' | 'failed' | 'cancelled'
  /** 供应商上报的本次请求用量，未上报时省略 */
  usage?: RunUsage
  /** 本次请求可公开的错误码，成功时省略 */
  errorCode?: string
}>

type CompactionRange = HookEvent & Readonly<{
  /** 摘要覆盖的最后一个历史条目，包含该条，无对应条目时为 null */
  coveredThroughEntryId: string | null
  /** 覆盖范围之后保留的首条历史记录，没有时为 null */
  firstKeptEntryId: string | null
  /** 压缩涉及本轮工具链时，例外保留的用户输入条目 ID */
  retainedInputEntryId?: string
}>

export type BeforeCompactionInput = CompactionRange & Readonly<{
  /** 首调或工具续调触发了本次压缩 */
  trigger: 'initial' | 'continuation'
  /** 触发压缩的主请求预算，单位为 Token */
  budget: Readonly<{
    /** 压缩前主请求的输入估算，含工具声明 */
    estimatedInput: number
    /** 扣除预留输出并应用预设限制后的输入上限 */
    inputLimit: number
    /** 指令、固定上下文、输入、工具声明等不可压缩部分 */
    fixedTokens: number
  }>
}>

export type AfterCompactionInput = CompactionRange & (
  // persisted 表示摘要是否写入线程，entryId 是已提交的摘要条目 ID
  /** run 已保存摘要 */
  | Readonly<{ persisted: true, entryId: string }>
  /** execute 仅在本次窗口使用摘要 */
  | Readonly<{ persisted: false, entryId: null }>
)

export type HookInputs = Readonly<{
  agentStarted: AgentStartedInput
  agentFinished: AgentFinishedInput
  runAccepted: RunAcceptedInput
  messageCommitted: MessageCommittedInput
  runDeleted: RunDeletedInput
  beforeModelRequest: BeforeModelRequestInput
  afterModelRequest: AfterModelRequestInput
  beforeCompaction: BeforeCompactionInput
  afterCompaction: AfterCompactionInput
}>

export type HookName = keyof HookInputs

export interface RunDataReader {
  get(query:{key:string;runId:string}):Promise<RunDataRow|null>;
  page(query:{key:string;cursor?:string;limit?:number}):Promise<{items:readonly (RunDataRow & {runId:string})[];cursor?:string}>;
}
export interface RunDataAPI extends RunDataReader {
  get(query:{key:string;runId?:string}):Promise<RunDataRow|null>;
  set(query:{key:string;value:Json;version?:number}):Promise<RunDataRow>;
  delete(query:{key:string;version?:number}):Promise<{deleted:boolean}>;
}

export type ScriptSignal=Readonly<{aborted:boolean;throwIfAborted():void}>;
export interface HookEvents {
  emit(input: {event:string;data:JsonObject}): Promise<void>
}
type SessionPorts=Readonly<{sessionId:string;events:HookEvents}>;
type NoSession=Readonly<{sessionId?:undefined;events?:undefined}>;
export type HookSession=SessionPorts|NoSession;
type HookBase=Readonly<{signal:ScriptSignal;world:BoundWorld|null;pluginData:PluginDataAPI}>;
export type RunDeletedContext=HookBase & Readonly<{sessionId:string;state?:StateReader}>;
type ReadPorts=Readonly<{state?:StateReader;runData?:RunDataReader}>;
type WritePorts=Readonly<{state?:StateAPI;runData:RunDataAPI}>;
type Bound<M extends AgentExecution['mode']>=SessionPorts & Readonly<{
  execution:AgentExecution & Readonly<{mode:M;sessionId:string}>
}>;
type Formal=Bound<'run'>;
type Temporary<M extends 'execute'|'complete'>=
  | (Bound<M> & Readonly<{state?:StateReader;runData?:M extends 'complete'?never:RunDataReader}>)
  | (NoSession & Readonly<{execution:AgentExecution & Readonly<{mode:M}>;state?:never;runData?:never}>);

type ExecutionHook=Exclude<HookName,'runDeleted'>;
type Terminal=(Formal & (ReadPorts|WritePorts)) | Temporary<'execute'> | Temporary<'complete'>;
type StagePorts<K extends ExecutionHook>=
  K extends 'runAccepted'|'messageCommitted' ? Formal & WritePorts :
  K extends 'beforeCompaction'|'afterCompaction' ? (Formal & WritePorts) | Temporary<'execute'> :
  K extends 'agentFinished' ? Terminal :
  (Formal & Partial<WritePorts>) | Temporary<'execute'> | Temporary<'complete'>;

/** The host grants ports for this notification's actual target and commit status. */
export type HookContext<K extends HookName=ExecutionHook>=
  K extends ExecutionHook ? HookBase & StagePorts<K> : RunDeletedContext;
export type NotificationHooks<C> = {
  [K in ExecutionHook]?: (param:HookInputs[K],ctx:C)=>unknown
}
export type LifecycleHooks = {
  [K in HookName]?: (param:HookInputs[K],ctx:HookContext<K>)=>unknown
}
