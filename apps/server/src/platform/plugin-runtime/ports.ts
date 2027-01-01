import type {Binding,HostHookContext} from '../session-runtime/extension.js';
import {z} from 'zod';
import {providerRef,type PluginDataAPI} from '@sillyrealms/contracts/plugin';
import type {Scope} from '../agent/capabilities.js';
import type {Ports} from '../../infra/script/index.js';
export function ports(data:PluginDataAPI,history:Scope['history'],writable:boolean,signal:AbortSignal) {
  const result:Ports={};
  for(const key of ['get','list','set','delete'] as const){
    if(writable||key==='get'||key==='list') result['pluginData.'+key]=q=>{
      signal.throwIfAborted();
      const call=data[key] as (value:unknown)=>unknown;
      return call(q);
    };
  }
  if(history) {
    result['history.run']=id=>{signal.throwIfAborted();return history.run(z.string().min(1).parse(id));};
    result['history.recent']=count=>{signal.throwIfAborted();return history.recent(z.int().positive().parse(count));};
    result['history.page']=q=>{
      signal.throwIfAborted();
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

export function runDataPorts(data:NonNullable<Binding['runData']>,signal:AbortSignal,writable:boolean):Ports {
  const api:Ports={
    'runData.page':q=>{
      signal.throwIfAborted();
      const {key,limit,cursor}=query.parse(q);
      return data.page({key,...(limit!==undefined&&{limit}),...(cursor!==undefined&&{cursor})});
    },
  };
  // Only a host-bound writer permits implicit current-run reads.
  if(writable&&'set' in data){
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

export function statePorts(state:Binding['state'],signal:AbortSignal,writable:boolean):Ports{
  if(!state)return {};
  const call=(operation:(request:unknown)=>unknown)=>(request:unknown)=>{
    signal.throwIfAborted();
    return operation(request);
  };
  return {
    'state.query':call(state.query),
    'state.latestRunSnapshot':call(state.latestRunSnapshot),
    'state.previousRunSnapshot':call(state.previousRunSnapshot),
    ...writable&&state.update&&{'state.update':call(state.update)},
  };
}

export function hookPorts(data:PluginDataAPI,ctx:HostHookContext):Ports {
  const formal=ctx.execution.mode==='run';
  return {
    ...ports(data,undefined,true,ctx.signal),
    ...statePorts(ctx.state,ctx.signal,formal),
    ...ctx.runData&&runDataPorts(ctx.runData,ctx.signal,formal),
    ...ctx.events&&{'events.emit':ctx.events.emit as (raw:unknown)=>Promise<void>},
  };
}
