import {useMemo,useLayoutEffect,useCallback,useRef,useState} from 'react';
import type {Json} from '@sillyrealms/contracts/stage';
import type {StateAPI,StateTarget,StateWriteTarget,WriteResult} from './types.js';
import {useSRSessionEvents} from './session.js';
import {useInvoke} from './invoke.js';

export function useSRStateAPI(){
  const invoke=useInvoke();
  return useMemo<StateAPI>(()=>({
    query:(target,paths,opts)=>invoke('state.query',{target,...paths&&{paths}},opts),
    latestRunSnapshot:(options={})=>invoke('state.latestRunSnapshot',options),
    previousRunSnapshot:options=>invoke('state.previousRunSnapshot',options),
    update:(target,updates)=>invoke('state.update',{target,updates}),
  }),[invoke]);
}

type Result={value:Json|undefined;exists:boolean};
const empty:Result={value:undefined,exists:false};
type StateResult=Result & {loading:boolean;error:Error|null;refresh():Promise<void>};
export function useSRState(path:string,target:StateWriteTarget):StateResult & {set(value:Json):Promise<WriteResult>};
export function useSRState(path:string,target:StateTarget):StateResult;
export function useSRState(path:string,input:StateTarget){
  const {scope}=input;
  const threadId=input.scope==='run'?input.threadId??'main':undefined;
  const runId=input.scope==='run'?input.runId:undefined;
  const target=useMemo<StateTarget>(()=>scope==='run'?{scope,threadId,...runId!==undefined&&{runId}}:{scope},[scope,threadId,runId]);
  const state=useSRStateAPI(),events=useSRSessionEvents();
  const [row,show]=useState<Result>(empty),[loading,busy]=useState(true),[error,fail]=useState<Error|null>(null);
  const pending=useRef<AbortController|null>(null);
  const refresh=useCallback(async()=>{
    pending.current?.abort();
    const ctrl=pending.current=new AbortController();
    busy(true);fail(null);
    try{
      const [field]=await state.query(target,[path],{signal:ctrl.signal});
      if(!ctrl.signal.aborted)show({value:field?.value,exists:field?.value!==undefined});
    }catch(e){if(!ctrl.signal.aborted){show(empty);fail(e as Error);}}
    finally{if(!ctrl.signal.aborted){pending.current=null;busy(false);}}
  },[state,path,target]);
  useLayoutEffect(()=>{
    show(empty);
    void refresh();
    const related=(a:string,b:string)=>a===b||a.startsWith(b+'.')||a.startsWith(b+'[');
    const off=events.subscribe(['state.changed','run.created','run.deleted','run.settled'],event=>{
      if(event.event!=='state.changed'){
        if(scope==='run'&&event.data.threadId===threadId&&(!runId||event.event==='run.deleted'))void refresh();
        return;
      }
      const {data}=event;
      if(data.scope==='run'&&data.threadId!==threadId)return;
      if(data.scope===scope&&(related(path,data.path)||related(data.path,path)))void refresh();
    });
    return ()=>{pending.current?.abort();pending.current=null;off();};
  },[events,path,scope,threadId,runId,refresh]);
  const result={...row,loading,error,refresh};
  if(target.scope==='run'&&target.runId===undefined)return result;
  const write:StateWriteTarget=target.scope==='run'?{...target,runId:target.runId!}:target;
  return {...result,async set(value:Json){return (await state.update(write,[{path,value}]))[0]!;}};
}
