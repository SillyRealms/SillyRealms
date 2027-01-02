import {createContext,useContext,useSyncExternalStore,type ComponentType,type ReactNode} from 'react';
import type {Identity,Invoke,Locale,Draft} from '@sillyrealms/contracts/frame';
import type {Message,RunPage,SessionEvent} from '@sillyrealms/contracts/session-events';
import type {StageView} from '@sillyrealms/contracts/session';
import type {ControlProps} from './controls.js';
import type {SessionView,SessionCommand,SRUI,WorldView} from './types.js';
export {quoteParts} from './markdown.js';
export type Live={view:StageView|null;status:SessionView['thread']['status'];latestRunId:string|null};
export type Watch=(fn:()=>void)=>()=>void;
export type Mount=import('@sillyrealms/contracts/plugin').ProviderRef & {id:string;props?:Record<string,unknown>|undefined;fallback?:ReactNode};
export type Runtime={
  controls:{[K in keyof ControlProps]:ComponentType<ControlProps[K]>};
  api:string;locale:Locale;invoke:Invoke<AbortSignal>;
  read:()=>Live;watch:Watch;
  session:()=>SessionView|null;watchSession:Watch;
  world:()=>WorldView|null;watchWorld:Watch;
  subscribe:(cb:(event:SessionEvent)=>void)=>()=>void;
  register:(owner:Identity,command:SessionCommand,execute:(args:string,signal:AbortSignal)=>Promise<void>)=>()=>void;
  getUI:(source:string,key:string,initial:unknown)=>unknown;
  setUI:(source:string,key:string,value:unknown)=>void;
  uiWatch:Watch;
  draft:()=>Draft;edit:(text:string)=>void;offer:(text:string)=>()=>void;
  liveTextStart?:(message:Message)=>number|undefined;
  history:()=>RunPage;historyWatch:Watch;earlier:()=>Promise<void>;
  mount?:(item:Mount)=>ReactNode;
  activityLabel:(name:'thinking'|'complete'|'calls'|'running'|'success'|'failed'|'interrupted'|'failures'|'interruptions',count?:number)=>string;
  renderToolDetail?:(run:RunPage['items'][number],resultId:string,close:()=>void)=>ReactNode;
  renderActions?:(run:RunPage['items'][number])=>ReactNode;
  report:(error:unknown)=>void;
};
export type Owner=Identity & {signal:AbortSignal};
export const RuntimeContext=createContext<Runtime|null>(null);
export const RevealContext=createContext<(provider:import('@sillyrealms/contracts/plugin').ProviderRef,id:string)=>ReturnType<SRUI['reveal']>>(()=>'unavailable');
export const OwnerContext=createContext<Owner|null>(null);
export function useRuntime(){
  const runtime=useContext(RuntimeContext);
  if(!runtime)throw Error('SR_CONTEXT_MISSING');
  return runtime;
}
export function useOwner(){
  const source=useContext(OwnerContext);
  if(!source)throw Error('SR_SOURCE_MISSING');
  return source;
}
export function useLive(){
  const r=useRuntime();
  return useSyncExternalStore(r.watch,r.read);
}
export function assetUrl(api:string,kind:'world'|'plugin'|'platform',id:string,uri:string|null){
  if(kind==='platform')return null;
  if(!uri)return null;
  if(/^https?:\/\//.test(uri))return uri;
  if(!uri.startsWith('sr-asset://assets/'))return null;
  const parts=uri.slice(11).split('/');
  if(parts.some(v=>!v||v==='..'||v==='.'||/[\\%?#]/.test(v)))return null;
  return api+'/assets/'+kind+'s/'+id.split('/').map(encodeURIComponent).join('/')+'/'+parts.map(encodeURIComponent).join('/');
}
