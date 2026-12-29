import type {ProviderRef} from '@sillyrealms/contracts/plugin';
import type {Asset,AssetSources,AssetPage} from '@sillyrealms/contracts/assets';
import type {Json} from '@sillyrealms/contracts/stage';
import type {ComponentConfig} from '@sillyrealms/contracts/session';
import type {RunRequest,TemporaryRequest,DirectRequest} from '@sillyrealms/contracts/agent-ui';
import type {ThreadTarget,ThreadRef,PageQuery,RunPage,RunView,RunDeleted,RunDataKey,RunDataRow,SessionEventData,SessionEvent,
  PlatformEvent,ProviderEvent,ThreadUsage} from '@sillyrealms/contracts/session-events';
import type {AgentProgress,TextResult,RunResult} from '@sillyrealms/contracts/stream';
import type {ImageInput,ImageResult,TtsInput,TtsResult,TtsDescription} from '@sillyrealms/contracts/media';
import type {Locale} from '@sillyrealms/contracts/frame';

export type ReadOptions={signal?:AbortSignal}
export type ImageControls=ReadOptions & {timeoutMs?:number}
export type TtsControls=ReadOptions & {timeoutMs?:number}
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
  readonly runtimeConfig: ComponentConfig | null
  readonly effectiveAgentId: string | null
  readonly status: 'unknown' | 'idle' | 'generating'
  readonly latestRunId: string | null
  readonly threads: {
    create(input: ThreadRef, opts?: ReadOptions): Promise<ThreadRef>
    list(q?: PageQuery, opts?: ReadOptions): Promise<{ items: readonly ThreadRef[], nextCursor: string | null }>
    get(id: string, opts?: ReadOptions): Promise<ThreadRef>
    delete(id: string, opts?: ReadOptions): Promise<{ deleted: true }>
  }
  readonly runs: {
    delete(target: {threadId: string, runId?: string}, opts?: ReadOptions): Promise<RunDeleted>
    query(q?: PageQuery & ThreadTarget, opts?: ReadOptions): Promise<RunPage>
    get(runId: string, opts?: ReadOptions & ThreadTarget): Promise<RunView>
  }
  readonly runData: {
    get(k: RunDataKey, opts?: ReadOptions): Promise<RunDataRow | null>
    set(k: RunDataKey & { value: Json, version?: number }, opts?: ReadOptions): Promise<RunDataRow>
    delete(k: RunDataKey & { version?: number }, opts?: ReadOptions): Promise<{ deleted: boolean }>
  }
  readonly events: SessionEvents
  readonly state: StateAPI
  usage(t?: ThreadTarget, opts?: ReadOptions): Promise<ThreadUsage>
  stop(t: ThreadTarget & { runId: string }, opts?: ReadOptions): Promise<void>
  setDraft(text: string): Promise<SetDraftResult>
  offerComposerPrediction(text: string): () => void
}
export type AgentControls<Id extends string | null = string | null> = ReadOptions & {
  timeoutMs?: number, onEvent?(e: AgentProgress<Id>): void
}
export type RunControls = AgentControls<string> & { onAccepted?(runId: string): void }
export interface SRAgent {
  run(req: Omit<RunRequest,'timeoutMs'>, controls?: RunControls): Promise<RunResult>
  execute(req: Omit<TemporaryRequest,'timeoutMs'>, controls?: AgentControls<null>): Promise<TextResult>
  complete(req: Omit<DirectRequest,'timeoutMs'>, controls?: AgentControls): Promise<TextResult>
}
export type CommandText = string | { default: string, translations?: Partial<Record<Locale, string>> }
export type CommandCall = {
  session: SessionView, agent: SRAgent, models: SRModels, capabilities: SRCapabilities
  rawArgs: string, signal: AbortSignal
}
export type SRUI = {
  /** Request this source's enabled story slot by its declaration ID. No preference is saved. */
  reveal(id:string): 'accepted' | 'narrow' | 'unavailable'
}
export type SessionCommand={
  id: string, title: CommandText, description?: CommandText
  placeholder?: CommandText, disabledReason?: CommandText, color?: string
  execute(call: CommandCall): void | Promise<void>
}
export type WorldView=import('@sillyrealms/contracts/session').WorldPresentation & {openingId?:string;userCharacterId?:string};
export type StateTarget={scope:'global'|'session'};
export type StateWriteTarget=StateTarget;
export type Field={path:string;value?:Json};
export type WriteResult=StateTarget & {
  path: string, success: boolean, errorCode: string | null, errorMessage: string | null
  stateScope?: 'global' | 'session', statePath?: string, rulePath?: string
}
export interface StateAPI {
  query(t:StateTarget, paths?:readonly string[],opts?: ReadOptions):Promise<readonly Field[]>
  update(t:StateWriteTarget,updates:readonly {path:string,value:Json}[]):Promise<readonly WriteResult[]>
}
export type ModelConnection = {
  id: string, name: string, providerId: string, modelId: string, taskTags: readonly string[]
}
export interface SRModels {
  list(q?: PageQuery & ReadOptions): Promise<{
    items: readonly ModelConnection[], hasMore: boolean, nextCursor: string | null
  }>
  describe(q: ReadOptions & { modelConfigId: string, operation: 'tts' }): Promise<TtsDescription>
}
export interface SRCapabilities {
  generateImages(input: ImageInput, controls?: ImageControls): Promise<ImageResult>
  tts(input: TtsInput, controls?: TtsControls): Promise<TtsResult>
}

export interface SRAssets {
  get(): Promise<AssetSources>
  get(query: (ProviderRef|{providerId?:never;providerType?:never}) & {uri:string;cursor?:never}): Promise<Asset | null>
  get(query: ProviderRef & {cursor?:string;uri?:never}): Promise<AssetPage>
  read(asset: Asset): Promise<Blob>
  read(uri: string, source?: ProviderRef): Promise<Blob>
  write(path: string, file: Blob): Promise<Asset>
}
