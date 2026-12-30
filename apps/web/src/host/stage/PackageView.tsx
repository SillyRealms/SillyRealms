import type {WorldPresentation} from '@sillyrealms/contracts/session';
import type {PluginPage} from '@sillyrealms/contracts/plugin';
import {useEffect,useRef,useState} from 'react';
import type {ComponentSource} from '@sillyrealms/contracts/stage';
import {ErrorNotice} from '../../ui/app/ui.js';
import {segment,type PageProps} from '../client/index.js';
import {pluginPath} from '../client/plugins.js';
import {mount} from './channel.js';

type Props=PageProps&{id:string}&(
  {instanceId?:never;page?:never;onStale?:never;onError?:never;title?:never;component:string;world:WorldPresentation;catalog?:readonly {id:string;path:string}[]}
  |{instanceId:string;page:PluginPage;onStale:()=>void;onError:(message:string)=>void;title:string;component?:never;world?:never;catalog?:never}
);
type PageSource={instanceId:string;binding:{token:string};entry:string;items:{id:string;component:string}[]};

export function PackageView({id,instanceId,page,onStale,onError,title,component,world,catalog,client,deployment,surface}:Props){
  const frame=useRef<HTMLIFrameElement>(null);
  const [height,size]=useState(1);
  const [error,fail]=useState('');
  const current=useRef(surface);
  const bridge=useRef<ReturnType<typeof mount>|undefined>(undefined);
  useEffect(()=>{
    current.current=surface;
    bridge.current?.send({type:'surface',locale:surface.locale,theme:surface.theme});
  },[surface]);
  useEffect(()=>{
    const life=new AbortController(),{signal}=life;
    fail('');
    function failed(error:Error){
      life.abort();
      const message=error.message||'COMPONENT_ERROR';
      if(onError)onError(message);
      else fail(message);
    }
    async function load(){
      const channel=mount(frame.current!,deployment,client,life,{component:true,fail:failed,resize:h=>size(Math.max(1,Math.ceil(h)))});
      const scope=crypto.randomUUID();
      if(world&&component){
        const sources=await client.call<ComponentSource[]>('/worlds/'+segment(id)+'/ui/component-sources?id='+segment(component)+'&expectedRevision='+world.revision,'GET',undefined,{signal});
        signal.throwIfAborted();
        const binding={scope,providerType:'world' as const,providerId:id};
        const first=sources[0];
        if(!first||first.id!==component||world.worldId!==id)throw Error('STALE_COMPONENT');
        channel.init({...current.current,kind:'world',layout:'autoHeight',world,entry:component,files:[{...binding,...first}],
          catalog:catalog?.map(c=>({id:c.id,path:c.path.replace('sr-asset://','')}))??[first]},[binding]);
      }else if(page){
        const {entry,items,instanceId:loaded,binding:credential}=await client.call<PageSource>(pluginPath(id)+'/pages/'+page,'GET',undefined,{signal});
        signal.throwIfAborted();
        if(loaded!==instanceId)throw Error('STALE_BINDING');
        if(!credential?.token)throw Error('INVALID_BINDING');
        const binding={scope,providerType:'plugin' as const,providerId:id};
        const files=Object.fromEntries(items.map(item=>[item.id,item.component]));
        channel.init({...current.current,kind:'plugin',layout:page==='home'?'fill':'autoHeight',entry,
          files:[{...binding,id:entry,path:entry,files,flat:true}]},[{...binding,settingsToken:credential.token}]);
      }
      bridge.current=channel;
    }
    void load().catch(error=>{
      if(signal.aborted)return;
      if(['STALE_BINDING','PLUGIN_INACTIVE','PLUGIN_NOT_FOUND','PLUGIN_PAGE_MISSING'].includes(error.message))onStale?.();
      failed(error);
    });
    return ()=>{bridge.current=undefined;life.abort();};
  },[id,instanceId,page,onStale,onError,component,world,catalog,client,deployment]);
  return <>{error&&<ErrorNotice message={error}/>}<iframe ref={frame} key={id+component} className="package-view"
    style={{height:page==='home'?'100%':height}} sandbox="allow-same-origin allow-scripts"
    title={title??'作品介绍'} referrerPolicy="origin"/></>;
}
