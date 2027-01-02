import type {ProviderRef} from '@sillyrealms/contracts/plugin';
import type {Asset,AssetSources,AssetPage} from '@sillyrealms/contracts/assets';
import type {Json} from '@sillyrealms/contracts/stage';
import type {ComponentConfig,ThinkingLevel} from '@sillyrealms/contracts/session';
import type {RunRequest,TemporaryRequest,DirectRequest} from '@sillyrealms/contracts/agent-ui';
import type {ThreadTarget,ThreadRef,PageQuery,RunPage,RunView,RunDeleted,RunDataKey,RunDataRow,RunDataPage,SessionEventData,SessionEvent,
  PlatformEvent,ProviderEvent,ThreadUsage} from '@sillyrealms/contracts/session-events';
import type {AgentProgress,CompleteProgress,TextResult,RunResult} from '@sillyrealms/contracts/stream';
import type {ImageInput,ImageResult,TtsInput,TtsResult,TtsDescription} from '@sillyrealms/contracts/media';
import type {Locale} from '@sillyrealms/contracts/frame';
export type RequestOptions={signal?:AbortSignal}
export type ImageControls=RequestOptions & {timeoutMs?:number}
export type TtsControls=RequestOptions & {timeoutMs?:number}
export type SetDraftResult = { ok: true } | { ok: false, reason: 'session_closed' | 'draft_too_long' }
export type SessionEventFilter = Readonly<{provider?:ProviderRef|null;events?:readonly [string,...string[]]}>
export interface SessionEvents {
  subscribe(listener:(event:SessionEvent)=>void):()=>void
  subscribe<K extends keyof SessionEventData>(
    names:readonly [K,...K[]] | {provider:null;events:readonly [K,...K[]]}, listener:(event:PlatformEvent<K>)=>void
  ):()=>void
  subscribe(filter:SessionEventFilter & {provider:null},listener:(event:PlatformEvent)=>void):()=>void
  subscribe<const K extends string>(filter:{provider:ProviderRef;events:readonly [K,...K[]]},listener:(event:ProviderEvent<K>)=>void):()=>void
  subscribe(filter:SessionEventFilter & {provider:ProviderRef},listener:(event:ProviderEvent)=>void):()=>void
  subscribe<const K extends string>(filter:{provider?:ProviderRef|null;events:readonly [K,...K[]]},listener:(event:SessionEvent<K>)=>void):()=>void
  subscribe(filter:SessionEventFilter,listener:(event:SessionEvent)=>void):()=>void
}

/* Each instance belongs to one turn, even when two consecutive turns are visible. */
export type StoryRunAsideProps = Readonly<{
  threadId: 'main'
  runId: string
  status: RunView['status']
  active: boolean
}>

/** Latest main-thread turn. Active marks the selected panel while expanded. */
export type StoryAfterProps = Readonly<{ threadId: 'main' } & (
  | { runId: null, status: null, active: false }
  | { runId: string, status: RunView['status'], active: boolean }
)>

export interface SessionView {
  readonly sessionId: string
  readonly title: string | null
  readonly runtimeConfig: ComponentConfig
  readonly thread: Readonly<{
    id: string
    status: 'unknown' | 'idle' | 'generating'
    latestRunId: string | null
    activeRunId: string | null
  }>
}
export interface ThreadAPI {
  create(input: ThreadRef, opts?: RequestOptions): Promise<ThreadRef>
  list(q?: PageQuery, opts?: RequestOptions): Promise<{ items: readonly ThreadRef[], nextCursor: string | null }>
  get(id: string, opts?: RequestOptions): Promise<ThreadRef>
  delete(id: string, opts?: RequestOptions): Promise<{ deleted: true }>
  usage(target?: ThreadTarget, opts?: RequestOptions): Promise<ThreadUsage>
}
type RunTarget = ThreadTarget & {runId:string}
export interface RunAPI {
  query(input?: ThreadTarget & PageQuery, opts?: RequestOptions): Promise<RunPage>
  get(target: RunTarget, opts?: RequestOptions): Promise<RunView>
  deleteTail(target: RunTarget, opts?: RequestOptions): Promise<RunDeleted>
  stop(target: RunTarget, opts?: RequestOptions): Promise<void>
  getData(target: RunDataKey, opts?: RequestOptions): Promise<RunDataRow | null>
  queryData(input: ThreadTarget & PageQuery & {key:string}, opts?: RequestOptions): Promise<RunDataPage>
  setData(input: RunDataKey & {value:Json, version?:number}, opts?: RequestOptions): Promise<RunDataRow>
  deleteData(input: RunDataKey & {version?:number}, opts?: RequestOptions): Promise<{deleted:boolean}>
}
export interface Composer {
  setDraft(text:string): Promise<SetDraftResult>
  offerPrediction(text:string): () => void
}
type ProgressControls<P extends AgentProgress> = RequestOptions & {
  /** Server-side deadline in milliseconds. */
  timeoutMs?: number
  /** Progress for this request only. */
  onEvent?(e: P): void
}
export type AgentControls<Id extends string | null = string | null> = ProgressControls<AgentProgress<Id>>
export type RunControls = AgentControls<string> & {
  /** The server committed the turn. After this point use RunAPI.stop to stop generation. */
  onAccepted?(runId: string): void
}
export interface AgentAPI {
  /** Prepare the preset with the new input and persist a turn. Aborting after acceptance detaches this caller. */
  run(req: Omit<RunRequest,'timeoutMs'>, controls?: RunControls): Promise<RunResult>
  /** Rebuild the preset context and answer a new input without saving a turn. */
  execute(req: Omit<TemporaryRequest,'timeoutMs'>, controls?: AgentControls<null>): Promise<TextResult>
  /**
   * Supply the full ordered message list. Only explicitly selected plugins provide tools and skills.
   * The entire input must fit after reserving output tokens. No thread history is loaded or saved.
   * @example
   * await agent.complete({
   *   messages: [{role:'system',content:'Translate to English.'},{role:'user',content:'渡口'}],
   *   options: {maxOutputTokens:128}, tag:'translation'
   * })
   */
  complete(req: Omit<DirectRequest,'timeoutMs'>, controls?: ProgressControls<CompleteProgress>): Promise<TextResult>
}
export type CommandText = string | { default: string, translations?: Partial<Record<Locale, string>> }
export type CommandCall = Readonly<{rawArgs:string, signal:AbortSignal}>
export type SRUI = {
  /** Request this source's enabled story slot by its declaration ID. No preference is saved. */
  reveal(id:string): 'accepted' | 'narrow' | 'unavailable'
}
export type SessionCommand={
  id: string, title: CommandText, description?: CommandText
  placeholder?: CommandText, disabledReason?: CommandText, color?: string
  execute(call: CommandCall): void | Promise<void>
}
import type {WorldDefinition,StateTarget,Field,StateAPI as StateAccess} from '@sillyrealms/contracts/world';
export type {StateTarget,StateWriteTarget,Field,WriteResult,RunSnapshot,WorldDefinition} from '@sillyrealms/contracts/world';
export type WorldView=WorldDefinition & Readonly<{openingId?:string;userCharacterId?:string}>;
export interface StateAPI extends StateAccess {
  query(t:StateTarget, paths?:readonly string[],opts?: RequestOptions):Promise<readonly Field[]>
}
export type ModelConnection = {
  id: string, name: string, providerId: string, modelId: string, taskTags: readonly string[]
  readonly thinkingLevels: readonly ThinkingLevel[]
}
export interface ModelConfigAPI {
  list(q?: PageQuery & RequestOptions): Promise<{
    items: readonly ModelConnection[], hasMore: boolean, nextCursor: string | null
  }>
  describe(q: RequestOptions & { modelConfigId: string, operation: 'tts' }): Promise<TtsDescription>
}
export interface CapabilityAPI {
  generateImages(input: ImageInput, controls?: ImageControls): Promise<ImageResult>
  tts(input: TtsInput, controls?: TtsControls): Promise<TtsResult>
}

export interface AssetAPI {
  get(): Promise<AssetSources>
  get(query: (ProviderRef|{providerId?:never;providerType?:never}) & {uri:string;cursor?:never}): Promise<Asset | null>
  get(query: ProviderRef & {cursor?:string;uri?:never}): Promise<AssetPage>
  read(asset: Asset): Promise<Blob>
  read(uri: string, source?: ProviderRef): Promise<Blob>
  write(path: string, file: Blob): Promise<Asset>
}
