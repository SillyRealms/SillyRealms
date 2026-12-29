import {z} from 'zod';
import type {Json,ComponentDeclaration,SlotDeclaration,MessageRule} from './stage.js';
import type {HookInputs} from './hooks.js';
export const hookNames=['UserPromptSubmit','RunAccepted','MessageCommitted','PreCompact','PostCompact',
  'PreModelRequest','PostModelRequest','PreToolUse','PostToolUse','Interrupt','Stop','run.completed','run.deleted'] as const satisfies readonly (keyof HookInputs)[];
export type HookName=keyof HookInputs;
export const pluginSpec="0.2";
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
export type Reference=ProviderRef & {refId:string};
export type UsedTool=(ProviderRef & {name:string})|{builtin:true;name:string};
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
export function isReference(v:unknown):v is Reference{
  return record(v)&&Object.keys(v).length===3&&Object.hasOwn(v,'refId')&&identifier(v.refId)&&providerFields(v);
}
export function isUsedTool(v:unknown):v is UsedTool{
  if(!record(v)||!Object.hasOwn(v,'name')||!identifier(v.name))return false;
  const count=Object.keys(v).length;
  return count===2&&Object.hasOwn(v,'builtin')&&v.builtin===true||count===3&&providerFields(v);
}
export function providerKey(ref:ProviderRef){return JSON.stringify([ref.providerType,ref.providerId]);}
export function sameProvider(a:ProviderRef,b:ProviderRef){return a.providerType===b.providerType&&a.providerId===b.providerId;}
export type CapabilityKey={kind:'variables'|'dynamicContext'}|{kind:'tools'|'skills'|'hooks';name:string};
export type CapabilityPatch=CapabilityKey & {installationRevision:string;enabled:boolean};
export type CapabilitySwitch=CapabilityKey & {enabled:boolean};
export type ToolDeclaration={name:string;title:string;description:string;arguments?:Record<string,'string'|'number'|'boolean'>};
export type PluginManifest={
  specVersion:typeof pluginSpec;id:string;name:string;version:string;
  author?:string;description?:string;license?:string;icon?:string;homepage?:string;minHostVersion?:string;
  locales?:Partial<Record<'zh-CN'|'en'|'ja',string>>;
  ui?:{components?:ComponentDeclaration[];slots?:SlotDeclaration[];messageRules?:MessageRule[]};
  settings?:string;agents?:{id:string;path:string;install?:boolean}[];
  runtime?:{entry:'quickjs';path:string;variables?:string[];dynamicContext?:true;tools?:ToolDeclaration[];hooks?:(keyof HookInputs)[]};
};
export type Group={scope:string;scopeId:string};
export type Address=Group & {key:string};
export type Match={id:string;version:number};
export type PluginRow=Address & Match & {value:Json;sort:number;createdAt:number;updatedAt:number};
export interface PluginDataAPI {
  get(k:Address):Promise<PluginRow|null>;
  list(q:Group & {limit?:number;cursor?:string}):Promise<{items:readonly PluginRow[];nextCursor:string|null}>;
  set(v:Address & {value:Json;sort?:number;ifMatch?:Match}):Promise<PluginRow>;
  delete(k:Address & {ifMatch?:Match}):Promise<void>;
}

export type {RunDataRow} from './session-events.js';
