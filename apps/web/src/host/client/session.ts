import type {SessionDetail,StoryExpansion} from '@sillyrealms/contracts/session';
import type {Changed} from '@sillyrealms/contracts/trace';
import {readView,readInfo,type StageUpdate} from '@sillyrealms/contracts/frame';
import {readSessionEvent,type RunPage,type SessionEvent} from '@sillyrealms/contracts/session-events';
import {directoryReply,resolveUI,identity,type ComponentReply,type ComponentDeclaration,type DirectoryReply,type EffectiveUI} from '@sillyrealms/contracts/stage';
import type {ProviderRef} from '@sillyrealms/contracts/plugin';
import {segment,type Client} from '../transport/http.js';
import {open} from '../transport/sse.js';

export type HostView=SessionDetail & DirectoryReply & {threadId:string;effectiveUI:EffectiveUI};
export function combine(detail:SessionDetail,directory:DirectoryReply,threadId:string):HostView{
  const {sessionId,title,runtimeConfig,effectiveAgentId,world}=detail;
  const {ui,uiErrors}=directory;
  return {sessionId,title,runtimeConfig,effectiveAgentId,world,threadId,ui,uiErrors,
    effectiveUI:resolveUI(ui,runtimeConfig.ui)};
}
export function consistent({world}:SessionDetail,{ui}:DirectoryReply){
  return ui.every(item=>item.providerType!=='world'||item.providerId===world?.worldId&&item.version===String(world.revision));
}
export function stageView({uiErrors:_errors,runtimeConfig:{observationEnabled:_observation,...runtimeConfig},...rest}:HostView):StageUpdate{
  return {view:{...rest,runtimeConfig}};
}

// Preferences may outlive the frame that wrote them. Serialize per client/save.
const writesByClient=new WeakMap<Client,Map<string,Promise<void>>>();
export function session(client:Client,id:string,signal:AbortSignal){
  let writes=writesByClient.get(client);
  if(!writes)writesByClient.set(client,writes=new Map());
  const path='/sessions/'+segment(id);
  function patch(change:object,keepalive=false){
    const save=async()=>readInfo(await client.call(path,'PATCH',change,{keepalive}),id);
    const pending=(writes!.get(id)??Promise.resolve()).then(save);
    const settled=pending.catch(()=>{}).then(()=>{if(writes!.get(id)===settled)writes!.delete(id);});
    writes!.set(id,settled);
    return pending;
  }
  const options=(cancel:AbortSignal)=>({signal:AbortSignal.any([signal,cancel])});
  return {
    async observe(changed:(event:Changed)=>void,pluginsChanged:()=>void,worldChanged:()=>void){
      const stream=await open(await client.request(path+'/events','GET',undefined,{signal},true));
      return (fn:(e:SessionEvent)=>void)=>stream((event,data)=>{
        if(event==='trace.changed')changed(data as Changed);
        else if(event==='plugins.changed')pluginsChanged();
        else if(event==='world.changed')worldChanged();
        else if(event==='session.event')fn(readSessionEvent(data,id));
        else throw Error('UNKNOWN_EVENT');
      });
    },
    async read(cancel=signal){
      await writes.get(id);
      return readView(await client.call(path,'GET',undefined,options(cancel)),id);
    },
    directory:async(cancel=signal)=>directoryReply.parse(await client.call(path+'/ui','GET',undefined,options(cancel))),
    saveExpansion:(key:keyof StoryExpansion,expanded:boolean)=>patch({[key]:expanded},true),
    history:(threadId:string)=>client.call<RunPage>(path+'/threads/'+segment(threadId)+'/runs','GET',undefined,{signal}),
    patch,
    components:(ref:ProviderRef,components:ComponentDeclaration[],version:string,cancel:AbortSignal)=>
      client.call<ComponentReply[]>(path+'/ui/components','POST',{...identity(ref),components,version},options(cancel)),
  };
}
