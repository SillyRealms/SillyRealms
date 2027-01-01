import {open} from '../transport/sse.js';
import {segment} from './index.js';
import {api,ApiError,client,json} from './request.js';
import type {PluginSource,PluginTranslations,PluginManifest,ToolDeclaration} from '@sillyrealms/contracts/plugin';
export type InstalledPlugin={
  id:string;source:PluginSource;installationRevision:string;instanceId:string|null;enabled:boolean;name?:string;
  error?:string;translations?:PluginTranslations;
  agents:{id:string;agentId:string;name:string;install:boolean}[];
  manifest?:PluginManifest|null;variables:string[];dynamicContext:boolean;
  tools:ToolDeclaration[];hooks:string[];
  skills:{name:string;description:string;disableModelInvocation:boolean;revision:string}[];
};
export function pluginName(plugin:Pick<InstalledPlugin,'id'|'name'|'manifest'|'translations'>,locale:keyof PluginTranslations){
  return plugin.translations?.[locale]?.name || plugin.manifest?.name || plugin.name || plugin.id;
}
export type {PluginManifest,PluginSource,PluginTranslations} from '@sillyrealms/contracts/plugin';
export const pluginPath=(id:string)=>'/plugins/'+id.split('/').map(segment).join('/');

export type PluginCheckResult={total:number;checked:number;newer:number;failed:number;skipped:number;retryAt?:number};
export function checkPluginUpdates(signal:AbortSignal){
  return api<PluginCheckResult>('/plugins/updates/check',{method:'POST',body:json({}),signal});
}

export function uninstallPlugin(id:string,installationRevision:string,deleteData:boolean){
  return api(pluginPath(id)+'/uninstall',{method:'POST',body:json({installationRevision,deleteData})});
}

export type PluginProgress={phase:'checking'|'downloading'|'verifying';bytes?:number};
export async function inspectGitHub<T>(id:string|undefined,url:string,signal:AbortSignal,progress:(value:PluginProgress)=>void){
  const path=(id?pluginPath(id):'/plugins')+'/inspect';
  const stream=await open(await client.request(path,'POST',id?{}:{url},{signal},true));
  let result:T|undefined;
  await stream((event,data)=>{
    if(event==='progress')progress(data as PluginProgress);
    if(event==='result')result=data as T;
    if(event==='error'){
      const {errorCode,errorMessage}=data as {errorCode:string;errorMessage:string};
      throw new ApiError(errorCode,errorMessage);
    }
  });
  if(!result)throw Error('STREAM_DISCONNECTED');
  return result;
}

export type UpdateNotice={count:number;id?:string;reason:'snapshot'|'catalog'|'upgrade'|'pin'};
export type NavigationItem={id:string;page:'home';name:string;translations:PluginTranslations;icon?:string;installationRevision:string};
export type PluginNavigationData={pinnedPlugins:string[];items:NavigationItem[]};
export const setPluginPin=(id:string,installationRevision:string,pinned:boolean)=>
  api(pluginPath(id)+'/pinned',{method:'PATCH',body:json({installationRevision,pinned})});
export async function watchPlugins(signal:AbortSignal,receive:(data:UpdateNotice)=>void){
  const stream=await open(await client.request('/plugins/updates','GET',undefined,{signal},true));
  return stream((event,data)=>{if(event==='updates')receive(data as UpdateNotice);});
}
