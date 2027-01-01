import type {RunDeletedInput,AgentExecution} from '@sillyrealms/contracts/hooks';
import type {RunDataReader,RunDataWriter} from '../threads/index.js';
import type {Target} from '@sillyrealms/contracts/session';
import type {ComponentDeclaration,ComponentSource,UIContribution} from '@sillyrealms/contracts/stage';
import type {CapabilityProvider} from '../agent/capabilities.js';
import type {BoundSkill} from '../skills/index.js';
export type Need = Readonly<{ includeVariables:boolean, includeContext: boolean, toolNames: readonly string[], skillNames?:readonly string[] }>
export type WorldAccess=Readonly<{
  world?:import('@sillyrealms/contracts/session').WorldDisplay;
  state?:{
    query(request:unknown):unknown;
    latestRunSnapshot(request?:unknown):unknown;
    previousRunSnapshot(request:unknown):unknown;
    update?(request:unknown):unknown;
  };
}>;
export type StateMethod=keyof NonNullable<WorldAccess['state']>;
export type Binding = WorldAccess & Readonly<{
  executionId: string
  threadId?: string
  mode: AgentExecution['mode']
  signal: AbortSignal
  instanceSignal?:AbortSignal
  need: Need
  variablesRunData?: RunDataReader | RunDataWriter
  runData?: RunDataReader | RunDataWriter
}>
export type DeletedHook=(input:RunDeletedInput,signal:AbortSignal,access?:WorldAccess)=>unknown;
type UIResult={ui:UIContribution;styleFailed?:boolean}|undefined;
export interface Source {
  readonly id: string
  readonly title: string
  readonly variableNames?:readonly string[]
  readonly variables?:boolean
  readonly dynamicContext?:boolean
  readonly skills?:readonly string[]
  readonly runDataNamespace?: string
  readonly tools: readonly { name: string, title: string, description: string }[]
  readUI?(target: Pick<Target,'sessionId'>, signal: AbortSignal): UIResult | Promise<UIResult>
  resourceVersion?(target:Pick<Target,'sessionId'>):string
  components?(target: Pick<Target,'sessionId'>, components: readonly ComponentDeclaration[], signal: AbortSignal): Promise<readonly ComponentSource[]>
  bind?(target: Target | undefined, execution: Binding): {
    skills?:Omit<BoundSkill,'signal'>[]
    provider?: CapabilityProvider
    revision?: string | number
  }
}

export type HostHookContext=WorldAccess & import('@sillyrealms/contracts/hooks').HookSession & Readonly<{
  execution:AgentExecution;signal:AbortSignal;captureError:boolean;runData?:RunDataWriter|RunDataReader;
}>;
export type LifecycleHooks=import('@sillyrealms/contracts/hooks').NotificationHooks<HostHookContext>;
export type {HookInputs} from '@sillyrealms/contracts/hooks';

// The plugin module owns the live set. A task keeps handles, never a key to
// re-resolve after package replacement.
export type Attachment={
  instanceId?:string;
  source?:Source;participant?:import('@sillyrealms/contracts/observation').Participant;
  hooks?:LifecycleHooks;deleted?:DeletedHook;
};
export type PluginInstance=Attachment & {id:string;abort:AbortController;retain():()=>void};
export type InstanceLease={
  bound:Map<string,PluginInstance>;
  subscribers:Map<string,[string,PluginInstance][]>;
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
