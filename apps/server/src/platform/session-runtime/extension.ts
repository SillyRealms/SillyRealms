import type {HookInputs,RunDeletedInput,RunCompletedContext,RunCompletedInput} from '@sillyrealms/contracts/hooks';
import type {Span} from '@sillyrealms/contracts/observation';
import type {RunDataReader,RunDataWriter} from '../threads/index.js';
import type {Target} from '@sillyrealms/contracts/session';
import type {ComponentDeclaration,ComponentSource,UIContribution} from '@sillyrealms/contracts/stage';
import type {CapabilityProvider} from '../agent/capabilities.js';
import type {BoundSkill} from '../skills/index.js';
export type Need = Readonly<{ completion?:boolean, includeVariables:boolean, includeContext: boolean, toolNames: readonly string[], skillNames?:readonly string[] }>
export type Binding = Readonly<{
  executionId: string
  threadId: string  // 本次会话操作已解析的公开 ID
  mode: 'run' | 'execute'
  signal: AbortSignal
  instanceSignal?:AbortSignal
  world?:{worldId:string;userCharacterId:string;openingId:string}
  need: Need
  variablesRunData?: RunDataReader | RunDataWriter
  runData?: RunDataReader | RunDataWriter
}>
export type DeletedHook=(input:RunDeletedInput,signal:AbortSignal)=>unknown;
export type CompletedHook=(input:RunCompletedInput,ctx:Readonly<Omit<RunCompletedContext,'runData'|'signal'|'pluginData'> & {
  runData:RunDataWriter;signal:AbortSignal;span?:Span;
}>)=>unknown;
type UIResult={ui:UIContribution;styleFailed?:boolean}|undefined;
export interface Source {
  readonly id: string
  readonly title: string
  readonly variableNames?:readonly string[]
  readonly variables?:boolean
  readonly dynamicContext?:boolean
  readonly completion?:boolean
  readonly skills?:readonly string[]
  snapshot?():Pick<Source,'variables'|'dynamicContext'|'completion'|'skills'|'tools'> & {hooks:readonly (keyof HookInputs)[];ui:boolean}
  readonly runDataNamespace?: string
  readonly tools: readonly { name: string, title: string, description: string }[]
  readUI?(target: Pick<Target,'sessionId'>, signal: AbortSignal): UIResult | Promise<UIResult>
  resourceVersion?(target:Pick<Target,'sessionId'>):string
  components?(target: Pick<Target,'sessionId'>, components: readonly ComponentDeclaration[], signal: AbortSignal): Promise<readonly ComponentSource[]>
  bind?(target: Target, execution: Binding): {
    skills?:Omit<BoundSkill,'signal'>[]
    hooks?: {'run.completed'?:CompletedHook}
    provider?: CapabilityProvider
    revision?: string | number
  }
}

export type HostHookContext=import('@sillyrealms/contracts/hooks').HookSession & Readonly<{
  signal:AbortSignal;captureError:boolean;runData?:RunDataWriter;
}>;
export type LifecycleHooks=import('@sillyrealms/contracts/hooks').NotificationHooks<HostHookContext>;
export type {HookInputs} from '@sillyrealms/contracts/hooks';

// The plugin module owns the live set. A task keeps handles, never a key to
// re-resolve after package replacement.
export type Attachment={
  source?:Source;participant?:import('@sillyrealms/contracts/observation').Participant;
  hooks?:LifecycleHooks;deleted?:DeletedHook;
};
export type PluginInstance=Attachment & {id:string;abort:AbortController;retain():()=>void};
export type InstanceLease={
  bound:Map<string,PluginInstance>;
  subscribers:Map<string,[string,PluginInstance][]>;
  settings:Map<string,ReturnType<NonNullable<Source['snapshot']>>>;
  release():void;
};
export type Instances={
  prepareRegistration(id:string,extension:Attachment,replacing:boolean):()=>()=>Promise<void>;
  lookup(id:string):PluginInstance|undefined;
  sources():Source[];
  deletions:ReadonlySet<PluginInstance>;
  acquire(ids:readonly string[],mode?:Binding['mode']):InstanceLease;
  inUse(id:string,hasBackground:(signal:AbortSignal)=>boolean):boolean;
  close():void;
};
export type CreateInstances=(drain?:(signal:AbortSignal)=>Promise<void>)=>Instances;
