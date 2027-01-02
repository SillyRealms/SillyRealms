import {providerKey,type ProviderRef} from '@sillyrealms/contracts/plugin';
import type { HistoryReader,Target } from './history.js';
import type { Declaration,Diagnostic,ModelInfo } from './model.js';
import { cancellable,copyJson,type JsonObject } from './values.js';

export type Scope=Readonly<{
  executionId:string;mode:'run'|'execute';input:string;
  definition:Readonly<{id:string;name:string}>;model:ModelInfo;
  target?:Target;history?:HistoryReader;signal:AbortSignal;
}>;
export type ToolScope=Scope|Readonly<{
  executionId:string;mode:'complete';model:ModelInfo;signal:AbortSignal;
  input?:never;definition?:never;target?:never;history?:never;
}>;
export type ContextContribution=Readonly<{key:string;title:string;detail?:string;content:string;retention:'temporary'|'history';dedup?:boolean}>;
export type Body=Readonly<{key:string;prompt:string;nodeIds?:readonly string[];path?:readonly (string|number)[]}>;
export type RenderBodies=(keys:readonly string[],signal:AbortSignal)=>Promise<readonly string[]>;
export type ToolResult=Readonly<{text:string;data?:JsonObject}>;
type Maybe<T>=T|Promise<T>;
export interface ToolCandidate extends Declaration {
  readonly title?:string;
  /** Count all recent tool results, exposing only this tool's successful data. */
  readonly recentResults?:number;
  execute(args:JsonObject,signal:AbortSignal,callId:string,recent?:readonly JsonObject[]):Maybe<ToolResult>;
  compact?():ToolResult;
  beforeCommit?(result:ToolResult):ToolResult;
  validateResult?(result:ToolResult,args:JsonObject,recent?:readonly JsonObject[]):void;
}
export interface CapabilityProvider {
  readonly provider:ProviderRef;
  readonly variablePath?:readonly string[];
  current?():boolean;
  readonly toolNames?:readonly string[];
  readonly bodies?:readonly Body[];
  variables?(scope:Scope):Maybe<JsonObject>;
  dynamicContext?(scope:Scope,render?:RenderBodies,report?:(id:string,decision:string)=>void):Maybe<readonly ContextContribution[]>;
  tools?(scope:ToolScope):Maybe<readonly ToolCandidate[]>;
}
export function bind<S extends ToolScope>(scope:S,providers:readonly CapabilityProvider[],diagnostics:Diagnostic[],timeout=10000) {
  const byId=new Map<string,CapabilityProvider>();
  for(const p of providers) {
    const key=providerKey(p.provider);
    if(byId.has(key)) throw Error('INVALID_PROVIDER');
    byId.set(key,Object.freeze({provider:p.provider,...p.variablePath&&{variablePath:p.variablePath},
      ...(p.current&&{current:p.current.bind(p)}),...(p.bodies && {bodies:copyJson(p.bodies)}),...(p.toolNames && {toolNames:copyJson(p.toolNames)}),
      ...(p.variables && {variables:p.variables.bind(p)}),...(p.dynamicContext && {dynamicContext:p.dynamicContext.bind(p)}),
      ...(p.tools && {tools:p.tools.bind(p)})}));
  }
  async function invoke<T>(provider:CapabilityProvider,method:'variables'|'dynamicContext'|'tools',fn:(local:S)=>Maybe<T>) {
    scope.signal.throwIfAborted();
    if(!provider[method])return;
    if(provider.current?.()===false)throw Error('SOURCE_REVOKED');
    const start=performance.now();
    const expiry=AbortSignal.timeout(timeout);
    const signal=AbortSignal.any([scope.signal,expiry]);
    let status='ok';
    try {
      const local={...scope,signal};
      Object.freeze(local);
      const value=await cancellable(signal,()=>fn(local));
      if(provider.current?.()!==false)return value;
      throw Error('SOURCE_REVOKED');
    }
    catch(error){
      status=expiry.aborted?'timeout':scope.signal.aborted?'cancelled':'failed';
      scope.signal.throwIfAborted();
      throw error;
    } finally {
      diagnostics.push({event:'provider',provider:provider.provider,method,status,ms:performance.now()-start});
    }
  }
  return {byId,invoke,scope,diagnostics};
}
export type Bound<S extends ToolScope=Scope>=ReturnType<typeof bind<S>>;
