import type {WorldPresentation} from '@sillyrealms/contracts/session';
import {useEffect,useRef,useState} from 'react';
import type {ComponentSource} from '@sillyrealms/contracts/stage';
import {ErrorNotice} from '../../ui/app/ui.js';
import {segment,type PageProps} from '../client/index.js';
import {pluginPath} from '../client/plugins.js';
import {mount} from './channel.js';
type Props=Pick<PageProps,'client'|'deployment'|'surface'>&{id:string}&(
  {instanceId?:never;onStale?:never;component:string;world:WorldPresentation;catalog?:readonly {id:string;path:string}[]}
  |{instanceId:string;onStale:()=>void;component?:never;world?:never;catalog?:never}
);
export function PackageView({id,instanceId,onStale,component,world,catalog,client,deployment,surface}:Props){
  const frame=useRef<HTMLIFrameElement>(null);
  const [height,size]=useState(1);
  const [error,fail]=useState('');
  useEffect(()=>{
    const life=new AbortController(),{signal}=life;
    fail('');
    const bridge=mount(frame.current!,deployment,client,life,{fail:e=>fail(e.message),resize:h=>size(Math.max(1,Math.ceil(h)))});
    async function load(){
      const scope=crypto.randomUUID();
      if(component&&world){
        const sources=await client.call<ComponentSource[]>('/worlds/'+segment(id)+'/ui/component-sources?id='+segment(component)+'&expectedRevision='+world.revision,'GET',undefined,{signal});
        const binding={scope,providerType:'world' as const,providerId:id};
        const first=sources[0];
        if(!first||first.id!==component||world.worldId!==id)throw Error('STALE_COMPONENT');
        bridge.init({...surface,kind:'introduction',world,entry:component,files:[{...binding,...first}],
          catalog:catalog?.map(c=>({id:c.id,path:c.path.replace('sr-asset://','')}))??[first]},[binding]);
      }else{
        const {entry,items,instanceId:loaded,binding:credential}=await client.call<{instanceId:string;binding:{token:string};entry:string;items:{id:string;component:string}[]}>(pluginPath(id)+'/setting','GET',undefined,{signal});
        if(signal.aborted)return;
        if(loaded!==instanceId){onStale?.();throw Error('STALE_BINDING');}
        if(!credential?.token)throw Error('INVALID_BINDING');
        const binding={scope,providerType:'plugin' as const,providerId:id};
        const files=Object.fromEntries(items.map(item=>[item.id,item.component]));
        bridge.init({...surface,kind:'settings',entry,files:[{...binding,id:entry,path:entry,files,flat:true}]},[{...binding,settingsToken:credential.token}]);
      }
    }
    void load().catch(e=>{if(!signal.aborted)fail(e.message);});
    return ()=>life.abort();
  },[id,instanceId,onStale,component,world,catalog,client,deployment,surface]);
  return <>{error&&<ErrorNotice message={error}/>}<iframe ref={frame} key={id+component} className="package-view" style={{height}} sandbox="allow-same-origin allow-scripts"
    title={component?'作品介绍':'插件设置'} referrerPolicy="origin"/></>;
}
