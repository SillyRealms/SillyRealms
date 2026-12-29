import type {Binding,HostHookContext} from '../session-runtime/extension.js';
import {z} from 'zod';
import {providerRef,type PluginDataAPI} from '@sillyrealms/contracts/plugin';
import type {Scope} from '../agent/capabilities.js';
import type {Ports} from '../../infra/script/index.js';
export function ports(data:PluginDataAPI,history:Scope['history'],writable:boolean,signal?:AbortSignal) {
  const result:Ports={};
  for(const key of ['get','list','set','delete'] as const){
    if(writable||key==='get'||key==='list') result['pluginData.'+key]=q=>{
      signal?.throwIfAborted();
      const call=data[key] as (value:unknown)=>unknown;
      return call(q);
    };
  }
  if(history) {
    result['history.run']=id=>history.run(z.string().min(1).parse(id));
    result['history.recent']=count=>history.recent(z.int().positive().parse(count));
    result['history.page']=q=>{
      const {view,type,role,provider,limit,cursor}=z.strictObject({view:z.enum(['effective','full']),
        type:z.enum(['context','message','compaction']).optional(),role:z.string().min(1).optional(),provider:providerRef.optional(),limit:z.int().positive().optional(),
        cursor:z.string().optional()}).parse(q);
      if(role&&type!=='message'||provider&&type!=='context')throw Error('INVALID_REQUEST');
      return history.page({view,...provider&&{provider},...type&&{type},...role&&{role},...(limit!==undefined&&{limit}),...(cursor!==undefined&&{cursor})});
    };
  }
  return result;
}

const runKey=z.string().min(1);
const lookup=z.strictObject({key:runKey,runId:runKey});
const currentLookup=lookup.partial({runId:true});
const query=z.strictObject({key:runKey,limit:z.int().positive().optional(),cursor:z.string().optional()});
const change=z.strictObject({key:runKey,version:z.int().nonnegative().optional()});
const write=change.extend({value:z.json()});

export function runDataPorts(data:NonNullable<Binding['runData']>,signal:AbortSignal,readOnly=false):Ports {
  const api:Ports={
    'runData.page':q=>{
      signal.throwIfAborted();
      const {key,limit,cursor}=query.parse(q);
      return data.page({key,...(limit!==undefined&&{limit}),...(cursor!==undefined&&{cursor})});
    },
  };
  // Only a host-bound writer permits implicit current-run reads.
  if(!readOnly&&'set' in data){
    api['runData.get']=q=>{
      signal.throwIfAborted();
      const {key,runId}=currentLookup.parse(q);
      return data.get(key,runId);
    };
    api['runData.set']=q=>{
      signal.throwIfAborted();
      const {key,value,version}=write.parse(q);
      return data.set(key,value,version);
    };
    api['runData.delete']=q=>{
      signal.throwIfAborted();
      const {key,version}=change.parse(q);
      return {deleted:data.delete(key,version)};
    };
  }else{
    api['runData.get']=q=>{
      signal.throwIfAborted();
      const {key,runId}=lookup.parse(q);
      return data.get(key,runId);
    };
  }
  return api;
}

export function statePorts(state:Binding['state'],signal:AbortSignal,readOnly=false):Ports{
  const call=(method:'query'|'update',request:unknown)=>{
    signal.throwIfAborted();
    if(!state)throw Error('WORLD_UNAVAILABLE');
    return state[method](request);
  };
  return {'state.query':request=>call('query',request),
    ...!readOnly&&{'state.update':(request:unknown)=>call('update',request)}};
}

export function hookPorts(data:PluginDataAPI,ctx:Omit<HostHookContext,'captureError'>,readOnly=false):Ports {
  return {
    ...ports(data,undefined,true,ctx.signal),
    ...statePorts(ctx.state,ctx.signal,readOnly),
    ...ctx.runData&&runDataPorts(ctx.runData,ctx.signal,readOnly),
    ...ctx.events&&{'events.emit':ctx.events.emit as (raw:unknown)=>Promise<void>},
  };
}
