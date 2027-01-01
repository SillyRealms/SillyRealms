import type {Observation} from '@sillyrealms/contracts/observation';
import type {CapabilityProvider,ToolCandidate} from './capabilities.js';
import type {AgentDefinition} from './definition.js';
import type {HistoryWindow,RunRecorder,Settlement} from './history.js';
import type {ExecutionHooks} from './hooks.js';
import type {BoundModel,GenerationOptions,Reply} from './model.js';

export type Caller =
  | Readonly<{kind:'platform'}>
  | Readonly<{kind:'plugin'|'world';providerId:string;instance:string;componentId:string}>;

type ThreadTarget=Readonly<{sessionId:string;threadId:string}>;
type Invocation =
  | Readonly<{mode:'run';agentId:string;target:ThreadTarget}>
  | Readonly<{mode:'execute';agentId:string;target:ThreadTarget|null}>
  | Readonly<{mode:'complete';target:Readonly<{sessionId:string}>|null}>;

export type RuntimeMetadata=Readonly<{
  executionId:string;
  caller:Caller;
  tag?:string;
  modelConfigId:string;
}> & Invocation;
export type Meta<M extends RuntimeMetadata['mode']>=Extract<RuntimeMetadata,{mode:M}>;

type Resources=Readonly<{
  model:BoundModel;
  trace?:Observation;
  providers?:readonly CapabilityProvider[];
  builtinTools?:readonly ToolCandidate[];
  hooks?:ExecutionHooks;
  options?:GenerationOptions;
  signal?:AbortSignal;
  check?:()=>void;
}>;

type Preset=Resources & {definition:AgentDefinition;input:string;messages?:never};
export type Formal=Preset & {meta:Meta<'run'>;history:HistoryWindow;record:RunRecorder;signal:AbortSignal};
export type Temporary=Preset & {meta:Meta<'execute'>;history?:HistoryWindow;record?:never};
export type Direct=Resources & {
  meta:Meta<'complete'>;
  messages:readonly Readonly<{role:'system'|'user'|'assistant';content:string}>[];
  input?:never;definition?:never;history?:never;record?:never;
};
export type RunOutcome=Settlement & {text:string;finishReason?:Reply['finishReason']};
