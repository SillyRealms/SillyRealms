import type {PluginPage} from '@sillyrealms/contracts/plugin';
import {assetDirectory} from '../../infra/files/asset-directory.js';
import {join} from 'node:path';
import {readFileSync,lstatSync,createReadStream,openSync} from 'node:fs';
import {z} from 'zod';
import {validatePackagePath} from '../../infra/files/package-path.js';
import {pluginComponents} from '@sillyrealms/ui-compiler/allowed';
import {readdir,lstat} from 'node:fs/promises';
import {parsePreset,type Preset} from '../agent-definitions/index.js';
import {discover,type Skill,type View} from '../skills/index.js';
import {parseManifest} from './manifest.js';
import type {PluginTranslations,ToolDeclaration,PluginSource,HookName} from '@sillyrealms/contracts/plugin';
import type {ComponentDeclaration} from '@sillyrealms/contracts/stage';

export type CatalogInfo=Readonly<{
  id:string;title:string;author?:string;translations?:PluginTranslations;
  variables:readonly string[];dynamicContext:boolean;hooks:readonly HookName[];
  tools:readonly ToolDeclaration[];
  skills:readonly {name:string;description:string;disableModelInvocation:boolean;revision:string}[];
}>;
export type CatalogEntry=CatalogInfo & {source:PluginSource;enabled:boolean;failed?:boolean};
export async function preparePackage(root:string,signal:AbortSignal){
  const opened=openPackage(root);
  const {manifest,view}=opened;
  return packageAt(root,await discover(view,manifest.id,manifest.version,signal),opened);
}
export function openPackage(root:string,{parse=parseManifest,measure}:{
  parse?:typeof parseManifest;measure?:(path:string,size:number)=>void;
}={}){
  if(!lstatSync(root).isDirectory())throw Error('INVALID_PLUGIN_DIRECTORY');
  function locate(relative:string){
    let path=root;
    for(const part of validatePackagePath(relative).split('/')){
      path=join(path,part);
      if(lstatSync(path).isSymbolicLink())throw Error('INVALID_PLUGIN_PATH');
    }
    const stat=lstatSync(path);
    if(!stat.isFile())throw Error('PLUGIN_FILE_MISSING');
    return {path,stat};
  }
  function input(relative:string){
    const file=locate(relative);
    measure?.(relative,file.stat.size);
    return file.path;
  }
  function read(relative:string){return new TextDecoder('utf-8',{fatal:true}).decode(readFileSync(input(relative)));}
  function source(path:string){
    if(!path.startsWith('components/')&&(!path.endsWith('.json')||path.includes('/')||path==='manifest.json'))throw Error('INVALID_DEPENDENCY');
    return read(path);
  }
  const manifest=parse(JSON.parse(read('manifest.json')));
  const view:View={
    async list(path){
      let dir=root;
      for(const part of validatePackagePath(path).split('/')){
        dir=join(dir,part);
        const stat=await lstat(dir).catch(error=>{
          if(path==='skills'&&error.code==='ENOENT')return;
          throw error;
        });
        if(!stat)return [];
        if(!stat.isDirectory())throw Error('INVALID_PLUGIN_PATH');
      }
      return (await readdir(dir,{withFileTypes:true})).map(e=>{
        if(!e.isFile()&&!e.isDirectory())throw Error('INVALID_PLUGIN_PATH');
        return {name:e.name,directory:e.isDirectory()};
      });
    },
    chunks:(path,signal)=>{
      signal.throwIfAborted();
      const file=input(path);
      return createReadStream(file,{signal,fd:openSync(file,'r')});
    },
  };
  return {assets:()=>assetDirectory(root),view,read,source,locate,manifest,relocate(path:string){root=path;}};
}
export function packageAt(root:string,skills:Skill[],opened=openPackage(root)){
  const {view,read,source,locate,manifest}=opened;
  if(!manifest.pages&&!manifest.runtime&&!manifest.agents&&!manifest.ui&&!skills.length)throw Error('INVALID_REQUEST');
  const runtime=manifest.runtime;
  const translations=Object.fromEntries(Object.entries(manifest.locales??{}).map(([lang,path])=>[lang,
    z.object({name:z.string().trim().min(1).optional(),description:z.string().optional(),
      tools:z.record(z.string(),z.strictObject({title:z.string(),description:z.string()})).optional()}).parse(JSON.parse(read(path)))]));
  const catalogInfo:CatalogInfo={id:manifest.id,title:manifest.name,...manifest.locales&&{translations},...manifest.author&&{author:manifest.author},
    variables:runtime?.variables??[],dynamicContext:!!runtime?.dynamicContext,hooks:manifest.runtime?.hooks??[],
    tools:runtime?.tools??[],skills:skills.map(({name,description,disableModelInvocation,revision})=>({name,description,disableModelInvocation,revision}))};
  if(manifest.icon)locate(manifest.icon);
  const catalog=new Map(manifest.ui?.components?.map(c=>[c.id,c.path]));
  function page(role:PluginPage){
    const path=manifest.pages?.[role];
    if(!path)throw Error('PLUGIN_PAGE_MISSING');
    return {entry:'Page',items:pluginComponents([{id:'Page',path}],source)};
  }
  function components(entries:readonly ComponentDeclaration[]){
    for(const entry of entries)if(catalog.get(entry.id)!==entry.path)throw Error('UNKNOWN_COMPONENT');
    return entries.map(({id,path})=>{
      const files:Record<string,string>={};
      pluginComponents([{id,path}],file=>files[file]=source(file));
      return {id,path,files};
    });
  }
  for(const field of ['home','settings','ui.components'] as const){
    try{
      if(field!=='ui.components'&&manifest.pages?.[field])page(field);
      if(field==='ui.components'&&catalog.size)pluginComponents(manifest.ui!.components!,source);
    }catch{
      throw Object.assign(Error('INVALID_REQUEST'),{packageField:manifest.id+'.manifest.json.'+(field==='ui.components'?field:'pages.'+field)});
    }
  }
  const script=manifest.runtime?read(manifest.runtime.path):null;
  const agents=new Map<string,Preset>();
  const presets:Preset[]=[];
  for(const agent of manifest.agents??[]){
    const raw=parsePreset(JSON.parse(read(agent.path)));
    if(raw.id!==agent.id)throw Error('PRESET_ID_MISMATCH');
    const id=manifest.id+'#'+raw.id;
    agents.set(raw.id,Object.freeze({...raw,id}));
    if(agent.install)presets.push({...raw,id:'plugin:'+id});
  }
  function asset(relative:string){
    if(relative!==manifest.icon)validatePackagePath(relative,'assets');
    return locate(relative);
  }
  return {assets:opened.assets,relocate:opened.relocate,manifest,skills,view,catalogInfo,script,presets,agents,translations,page,components,asset};
}
export type Package=ReturnType<typeof packageAt>;
