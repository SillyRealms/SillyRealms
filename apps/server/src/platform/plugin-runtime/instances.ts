import {executionHookNames} from '@sillyrealms/contracts/plugin';
import type {Attachment,Binding,CreateInstances,PluginInstance} from '../session-runtime/extension.js';

type Instance=PluginInstance & {users:number;idle?:()=>void};
export const createPluginInstances:CreateInstances=drain=>{
  const entries=new Map<string,Instance>();
  const live=new Set<Instance>();
  const deletions=new Set<Instance>();
  const notifications=new Map<string,Set<string>>();
  function index(id:string,instance?:Instance){
    for(const [mode,names] of Object.entries(executionHookNames)){
      const ids=notifications.get(mode);
      ids?.delete(id);
      if(names.some(key=>instance?.hooks?.[key])){
        if(ids)ids.add(id);
        else notifications.set(mode,new Set([id]));
      }
    }
  }
  function release(instance:Instance){
    if(--instance.users===0)instance.idle?.();
  }
  async function retire(instance:Instance){
    if(instance.users)await new Promise<void>(resolve=>{instance.idle=resolve;});
    await drain?.(instance.abort.signal);
    instance.abort.abort();
    live.delete(instance);
  }
  function prepareRegistration(id:string,extension:Attachment,replacing:boolean){
    const tools=new Set(extension.source?.tools.map(t=>t.name));
    if(!id||id.trim()!==id||['platform','__proto__','constructor','prototype'].includes(id)||entries.has(id)!==replacing||
      extension.source && (extension.source.id!==id || tools.size!==extension.source.tools.length))
      throw Error('INVALID_EXTENSION');
    const instance:Instance={...extension,id,abort:new AbortController(),users:0,retain(){
      instance.abort.signal.throwIfAborted();
      instance.users++;
      return ()=>release(instance);
    }};
    return ()=>{
      const previous=entries.get(id);
      entries.set(id,instance);
      index(id,instance);
      live.add(instance);
      if(previous){deletions.delete(previous);void retire(previous);}
      if(instance.deleted)deletions.add(instance);
      return async()=>{
        if(entries.get(id)!==instance)return;
        entries.delete(id);
        index(id);
        deletions.delete(instance);
        await retire(instance);
      };
    };
  }
  // Retired registrations can still hold tasks after a disable or replacement.
  function inUse(id:string,hasBackground:(signal:AbortSignal)=>boolean){
    for(const instance of live){
      if(instance.id===id&&(instance.users>0||hasBackground(instance.abort.signal)))return true;
    }
    return false;
  }
  function acquire(ids:readonly string[],mode?:Binding['mode']) {
    const bound=new Map<string,PluginInstance>();
    const subscribers=new Map<string,[string,PluginInstance][]>();
    const listeners=mode&&notifications.get(mode);
    const candidates=new Set(listeners?[...listeners,...ids]:ids);
    for(const id of candidates){
      const instance=entries.get(id);
      if(!instance)continue;
      bound.set(id,instance);
      if(!mode||!instance.hooks)continue;
      for(const key of executionHookNames[mode]){
        if(!instance.hooks[key])continue;
        const list=subscribers.get(key)??[];
        list.push([id,instance]);
        subscribers.set(key,list);
      }
    }
    const releases=Array.from(bound.values(),instance=>instance.retain());
    return {bound,subscribers,release(){
      for(const done of releases.splice(0))done();
      subscribers.clear();
      bound.clear();
    }};
  }
  function close(){
    for(const instance of live)instance.abort.abort();
    entries.clear();
    deletions.clear();
    notifications.clear();
  }
  return {deletions,prepareRegistration,acquire,inUse,close,
    lookup:(id:string)=>entries.get(id),sources:()=>[...entries.values()].flatMap(e=>e.source??[])};
};
