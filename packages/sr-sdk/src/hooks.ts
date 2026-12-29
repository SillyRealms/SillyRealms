import {providerKey} from '@sillyrealms/contracts/plugin';
import {useContext,useMemo,useState,useRef,useLayoutEffect,useSyncExternalStore,useCallback} from 'react';
import type {Json} from '@sillyrealms/contracts/stage';
import {RevealContext,useLive,useOwner,useRuntime} from './runtime.js';
import {services,assetService} from './services.js';
import type {SRUI,SessionCommand,StateTarget,WorldView} from './types.js';

function useServices(){
  const r=useRuntime(),source=useOwner();
  return useMemo(()=>services(r,source),[r,source]);
}
export const useSRAgent=()=>useServices().agent;
export const useSRModels=()=>useServices().models;
export const useSRCapabilities=()=>useServices().capabilities;
export const useSRStateAPI=()=>useServices().state;
export function useSRAssets(){
  const runtime=useRuntime(),owner=useOwner();
  return useMemo(()=>assetService(runtime,owner),[runtime,owner]);
}
export function useSRPlugin(){
  const api=useServices();
  if(useOwner().providerType!=='plugin')throw Error('PLUGIN_REQUIRED');
  return api.plugin;
}
export function useSRSession(){
  const live=useLive(),s=useServices();
  return useMemo(()=>s.session(),[live,s]);
}
export function useSRWorld():WorldView;
export function useSRWorld(options:{optional:true}):WorldView|null;
export function useSRWorld(options?:{optional:true}){
  const {introduction}=useRuntime();
  const world=useLive().view?.world??introduction;
  if(!world&&!options?.optional)throw Error('WORLD_UNAVAILABLE');
  return world??null;
}
export const useSRLocale=()=>useRuntime().locale;
export function useSRUI():SRUI{
  const owner=useOwner();
  const reveal=useContext(RevealContext);
  return useMemo<SRUI>(()=>({
    reveal(id){
      if(owner.providerType==='platform'||owner.signal.aborted||typeof id!=='string'||!id)return 'unavailable';
      return reveal(owner,id);
    },
  }),[owner,reveal]);
}
export function useSRUIState<T>(key:string,initial:T):readonly [T,(value:T|((prev:T)=>T))=>void]{
  const runtime=useRuntime(),owner=useOwner(),{signal}=owner;
  const id=owner.providerType==='platform'?'platform':providerKey(owner);
  const read=()=>runtime.getUI(id,key,initial) as T;
  const state=useSyncExternalStore(runtime.uiWatch,read);
  return [state,v=>!signal.aborted&&runtime.setUI(id,key,typeof v==='function'?(v as (prev:T)=>T)(read()):v)];
}
export function useSRCommand(command:SessionCommand){
  const runtime=useRuntime(),owner=useOwner(),s=useServices();
  const current=useRef(command);
  current.current=command;
  const signature=JSON.stringify(command);
  useLayoutEffect(()=>{
    if(!runtime.read().view)return;
    return runtime.register(owner,current.current,async(rawArgs,signal)=>{
      await current.current.execute({session:s.session(),agent:s.agent,models:s.models,capabilities:s.capabilities,rawArgs,signal});
    });
  },[signature,runtime,owner,s]);
}
type Result={value:Json|undefined;exists:boolean};
const empty:Result={value:undefined,exists:false};
export function useSRState(path:string,{scope}:StateTarget){
  const {state,events}=useSRSession();
  const [row,show]=useState<Result>(empty),[loading,busy]=useState(true),[error,fail]=useState<Error|null>(null);
  const pending=useRef<AbortController|null>(null);
  const refresh=useCallback(async()=>{
    pending.current?.abort();
    const ctrl=pending.current=new AbortController();
    busy(true);fail(null);
    try{
      const [field]=await state.query({scope},[path],{signal:ctrl.signal});
      if(!ctrl.signal.aborted)show({value:field?.value,exists:field?.value!==undefined});
    }catch(e){if(!ctrl.signal.aborted)fail(e as Error);}
    finally{if(!ctrl.signal.aborted){pending.current=null;busy(false);}}
  },[state,path,scope]);
  useLayoutEffect(()=>{
    show(empty);
    void refresh();
    const related=(a:string,b:string)=>a===b||a.startsWith(b+'.')||a.startsWith(b+'[');
    const off=events.subscribe(['state.changed'],({data})=>{
      if(data.scope===scope&&(related(path,data.path)||related(data.path,path)))void refresh();
    });
    return ()=>{pending.current?.abort();pending.current=null;off();};
  },[events,path,scope,refresh]);
  async function set(value:Json){return (await state.update({scope},[{path,value}]))[0]!;}
  return {...row,loading,error,refresh,set};
}
