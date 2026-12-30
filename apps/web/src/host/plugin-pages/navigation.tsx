import {createContext,useCallback,useContext,useEffect,useRef,useState,type ReactNode} from 'react';
import {NavLink} from 'react-router-dom';
import {Puzzle} from 'lucide-react';
import {useTranslation} from 'react-i18next';
import {currentLocale} from '../../ui/i18n/instance.js';
import {api,client} from '../client/request.js';
import {pluginName,pluginPath,watchPlugins,type NavigationItem,type PluginNavigationData,type UpdateNotice} from '../client/plugins.js';

type State={
  ready:boolean;
  navigation:PluginNavigationData|null;
  refreshNavigation:()=>void;
  subscribe:(receive:(notice:UpdateNotice)=>void)=>()=>void;
};
const Context=createContext<State|null>(null);
export function usePluginPages(){
  const value=useContext(Context);
  if(!value)throw Error('Missing PluginPagesProvider');
  return value;
}

export function PluginPagesProvider({children}:{children:ReactNode}){
  const [ready,setReady]=useState(false);
  const [navigation,setNavigation]=useState<PluginNavigationData|null>(null);
  const [listeners]=useState(()=>new Set<(notice:UpdateNotice)=>void>());
  const subscribe=useCallback((receive:(notice:UpdateNotice)=>void)=>{
    listeners.add(receive);
    return ()=>{listeners.delete(receive);};
  },[listeners]);
  const pending=useRef<AbortController|null>(null);
  const retry=useRef<number|undefined>(undefined);
  const refreshNavigation=useCallback(function refresh(){
    clearTimeout(retry.current);
    pending.current?.abort();
    const controller=pending.current=new AbortController();
    const {signal}=controller;
    void api<PluginNavigationData>('/plugins/navigation',{signal}).then(data=>{
      if(!signal.aborted)setNavigation(data);
    }).catch(()=>{
      if(!signal.aborted)retry.current=window.setTimeout(refresh,5000);
    });
  },[]);
  useEffect(()=>{
    const controller=new AbortController();
    let timer:number|undefined,started=false;
    function start(){
      started=true;
      setReady(true);
      refreshNavigation();
    }
    // Read after the initial snapshot to avoid a subscription gap. Allow HTTP-only use if SSE stalls.
    const fallback=window.setTimeout(start,300);
    function connect(){
      void watchPlugins(controller.signal,notice=>{
        if(controller.signal.aborted)return;
        if(!started){clearTimeout(fallback);start();return;}
        if(notice.reason!=='upgrade')refreshNavigation();
        if(notice.reason!=='pin')for(const receive of listeners)receive(notice);
      }).catch(()=>{}).finally(()=>{
        if(!controller.signal.aborted)timer=window.setTimeout(connect,5000);
      });
    }
    connect();
    return ()=>{
      controller.abort();pending.current?.abort();
      clearTimeout(fallback);clearTimeout(timer);clearTimeout(retry.current);
    };
  },[listeners,refreshNavigation]);
  return <Context.Provider value={{ready,navigation,refreshNavigation,subscribe}}>{children}</Context.Provider>;
}

function Icon({item}:{item:NavigationItem}){
  const [url,setUrl]=useState('');
  const {id,icon,installationRevision}=item;
  useEffect(()=>{
    if(!icon)return;
    const controller=new AbortController();
    const {signal}=controller;
    let src='';
    void client.request(pluginPath(id)+'/icon?revision='+installationRevision,'GET',undefined,{signal})
      .then(async response=>{
        if(!response.ok||!response.headers.get('Content-Type')?.startsWith('image/'))return;
        const blob=await response.blob();
        if(!signal.aborted)setUrl(src=URL.createObjectURL(blob));
      }).catch(()=>{});
    return ()=>{controller.abort();if(src)URL.revokeObjectURL(src);};
  },[id,icon,installationRevision]);
  return url?<img alt="" src={url} width={17} height={17} onError={()=>setUrl('')}/>:<Puzzle size={17}/>;
}
export function PluginNavigation(){
  const {navigation}=usePluginPages();
  useTranslation();
  return <>{navigation?.items.map(item=>{
    const name=pluginName(item,currentLocale());
    return <NavLink key={item.id} data-plugin={item.id} to={pluginPath(item.id)+'/'+item.page} title={name}>
      <Icon key={item.installationRevision} item={item}/><span>{name}</span>
    </NavLink>;
  })}</>;
}
