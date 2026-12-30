import {useCallback,useEffect,useRef} from 'react';
import {useNotify} from '../../ui/components/ui/Notifications.js';
import {api} from '../client/request.js';
import {useResource} from '../controls/management/data.js';
import {usePluginPages} from './navigation.js';

// Keep the current tree mounted while reconciling an SSE update or a new snapshot.
export function usePluginResource<T>(path:string,pluginId?:string){
  const {subscribe,ready}=usePluginPages();
  const catalog=useResource<T>(ready?path:null);
  const {replace}=catalog;
  const notify=useNotify();
  const pending=useRef<AbortController|null>(null);
  const refresh=useCallback(async()=>{
    pending.current?.abort();
    const controller=pending.current=new AbortController();
    const {signal}=controller;
    try{
      const data=await api<T>(path,{signal});
      if(!signal.aborted)replace(data);
    }catch(error){if(!signal.aborted)notify({error});}
    finally{if(pending.current===controller)pending.current=null;}
  },[path,replace,notify]);
  useEffect(()=>{
    const off=subscribe(notice=>{
      if(pluginId&&(notice.reason==='upgrade'||notice.id&&notice.id!==pluginId))return;
      void refresh();
    });
    return ()=>{off();pending.current?.abort();};
  },[subscribe,refresh,pluginId]);
  return {...catalog,refresh,loading:!ready||catalog.loading};
}
