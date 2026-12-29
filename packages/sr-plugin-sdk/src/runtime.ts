import type {Json,JsonObject} from '@sillyrealms/contracts/stage';
import type {AgentConfig} from '@sillyrealms/contracts/session';
export type {HookContext,HookEvents,HookSession,LifecycleHooks} from '@sillyrealms/contracts/hooks';
import type {LifecycleHooks,ScriptSignal} from '@sillyrealms/contracts/hooks';
import type {PluginDataAPI,RunDataRow,ProviderRef} from '@sillyrealms/contracts/plugin';

export type ScriptScope=Readonly<{
  providerType:'plugin';providerId:string;executionId:string;mode:'run'|'execute';input:string;
  target?:{threadId:string;throughEntryId:string|null};
  definition:{id:string;name:string;};
  model:{id:string;contextWindow:number;maxTokens:number;reasoning:boolean};
}>;
export type Visible={runId:string;entryId:string;role:'assistant'|'user';content:string;timestamp:number};
export interface PluginHistory {
  recent(turns:number):Promise<readonly Visible[]>;
  run(id:string):Promise<{status:string;stopReason:string|null;messages:readonly Visible[]}>;
  page(query:{view:'effective'|'full';type?:'context'|'message'|'compaction';role?:string;provider?:ProviderRef;cursor?:string;limit?:number}):Promise<{items:readonly JsonObject[];cursor?:string;summary?:JsonObject}>;
}
export type ContextContribution=Readonly<{key:string;title:string;detail?:string;content:string;retention:'temporary'|'history';dedup?:boolean}>;
type ReadData=Pick<PluginDataAPI,'get'|'list'>;
import type {StateAPI,StateReader,BoundWorld} from '@sillyrealms/contracts/world';
type BaseCtx=Readonly<{sessionId:string;runtimeConfig:AgentConfig;world:BoundWorld|null;signal:ScriptSignal;history?:PluginHistory;pluginData:ReadData}>;
export type {RunDataRow,PluginDataAPI};
export type {RunUsage,RunDataAPI,RunDataReader,RunCompletedInput,RunCompletedContext,RunDeletedInput,RunDeletedContext} from '@sillyrealms/contracts/hooks';
import type {RunDataAPI,RunDataReader} from '@sillyrealms/contracts/hooks';
export type VariablesCtx=BaseCtx & (
  | Readonly<{mode:'run';state:StateAPI;runData:RunDataAPI}> | Readonly<{mode:'execute';state:StateReader;runData:RunDataReader}>);
export type DynamicContextCtx=VariablesCtx;
export type ToolCtx=Omit<BaseCtx,'pluginData'> & (
  | Readonly<{mode:'run';state:StateAPI;pluginData:PluginDataAPI}> | Readonly<{mode:'execute';state:StateReader;pluginData:ReadData}>);
export type ToolResult=Readonly<{text:string;data?:JsonObject;summary?:string;references?:readonly {refId:string}[]}>;
type Result<T>=T|Promise<T>;
export type PluginTool=(args:JsonObject,scope:ScriptScope,ctx:ToolCtx)=>Result<ToolResult>;
export type PluginEntry={
  hooks?:LifecycleHooks;
  variables?(scope:ScriptScope,ctx:VariablesCtx):Result<JsonObject>;
  dynamicContext?(scope:ScriptScope,ctx:DynamicContextCtx):Result<readonly ContextContribution[]>;
  tools?:Readonly<Record<string,PluginTool>>;
};


export type SkillContext=Readonly<{
  signal:ScriptSignal;
  resources:{readText(path:string):Promise<string>;readBytes(path:string):Promise<string>};
}>;
export type SkillScript<Input extends JsonObject=JsonObject,Output extends Json=Json>={
  run(input:Readonly<Input>,ctx:SkillContext):Output|Promise<Output>;
};
