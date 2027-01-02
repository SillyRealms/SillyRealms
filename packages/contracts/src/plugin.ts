import {z} from 'zod';
import type {Json,JsonObject} from './stage.js';
export {hookNames,executionHookNames,type HookName} from './hooks.js';
export const pluginSpec='0.4';
export type PluginPage=keyof import('./plugin-manifest.js').PluginPages;
export type PluginSource='github'|'local';
export type PluginTranslations=Partial<Record<'zh-CN'|'en'|'ja',{
  name?:string|undefined;
  description?:string|undefined;
  tools?:Record<string,{title:string;description:string}>|undefined;
}>>;
export const pluginIdPattern=/^[a-z0-9][a-z0-9_-]*\/[a-z0-9][a-z0-9_-]*$/;
export const providerRef=z.strictObject({
  providerType:z.enum(['world','plugin']),providerId:z.string().min(1).refine(v=>v===v.trim()),
}).refine(v=>v.providerType==='world'||pluginIdPattern.test(v.providerId));
export type ProviderType='world'|'plugin';
export type ProviderRef=Readonly<{providerType:ProviderType;providerId:string}>;
export type UsedTool=(ProviderRef & {name:string})|{builtin:true;name:string};
export type ToolProvider=(ProviderRef | {providerType:'builtin';providerId:null}) & {
  toolName:string;
  data:JsonObject|null;
};
export function toolProvider(ref:UsedTool,data:ToolProvider['data']=null):ToolProvider{
  const source='builtin' in ref?{providerType:'builtin' as const,providerId:null}:
    {providerType:ref.providerType,providerId:ref.providerId};
  return {...source,toolName:ref.name,data};
}

export const toolSelector=z.strictObject({providerType:providerRef.shape.providerType,toolName:z.string().min(1).refine(v=>v.trim()===v)});
export type ToolSelector=z.infer<typeof toolSelector>;
function identifier(v:unknown):v is string {
  return typeof v==='string'&&v.length>0&&v.trim()===v;
}
function record(v:unknown):v is Record<string,unknown>{
  return !!v&&typeof v==='object'&&!Array.isArray(v);
}
function providerFields(v:Record<string,unknown>){
  return Object.hasOwn(v,'providerType')&&Object.hasOwn(v,'providerId')&&identifier(v.providerId)&&
    (v.providerType==='world'||v.providerType==='plugin'&&pluginIdPattern.test(v.providerId));
}
export function isProviderRef(v:unknown):v is ProviderRef{
  return record(v)&&Object.keys(v).length===2&&providerFields(v);
}
export function isUsedTool(v:unknown):v is UsedTool{
  if(!record(v)||!Object.hasOwn(v,'name')||!identifier(v.name))return false;
  const count=Object.keys(v).length;
  return count===2&&Object.hasOwn(v,'builtin')&&v.builtin===true||count===3&&providerFields(v);
}
export function providerKey(ref:ProviderRef){return JSON.stringify([ref.providerType,ref.providerId]);}
export function sameProvider(a:ProviderRef,b:ProviderRef){return a.providerType===b.providerType&&a.providerId===b.providerId;}
export type {PluginManifest,PluginPages,ToolDeclaration} from './plugin-manifest.js';
export type Group={scope:string;scopeId:string};
export type Address=Group & {key:string};
export type Match={id:string;version:number};
export type PluginRow=Address & Match & {value:Json;sort:number;createdAt:number;updatedAt:number};
export interface PluginDataAPI {
  get(k:Address):Promise<PluginRow|null>;
  list(q:Group & {limit?:number;cursor?:string}):Promise<{items:readonly PluginRow[];nextCursor:string|null}>;
  /** Creates a new row, or updates the exact row and version specified by ifMatch. Rejects on conflict. */
  set(v:Address & {value:Json;sort?:number;ifMatch?:Match}):Promise<PluginRow>;
  delete(k:Address & {ifMatch?:Match}):Promise<void>;
}

export type {RunDataRow} from './session-events.js';
