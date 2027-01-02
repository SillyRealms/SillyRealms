import {dispatchAssets,type AssetCaller} from './assets.js';
import {methods,type Method} from '@sillyrealms/contracts/frame';
import type {ThinkingLevel} from '@sillyrealms/contracts/session';
import {segment,query,type Client} from '../transport/http.js';
import type {Receive} from '../transport/sse.js';
import {infer} from './agent.js';
const settingsMethods=new Set<Method>(['plugin.get','plugin.list','plugin.set','plugin.delete','runData.get','runData.query']);
export type Caller=AssetCaller & {token?:string;settingsToken?:string};
export function dispatch(client:Client,sid:string|null,caller:Caller,method:Method,value:unknown,signal:AbortSignal,progress:Receive,trace=false){
  const {providerId,providerType,token}=caller;
  const settings=!sid&&providerType==='plugin';
  const settingsData=settings&&settingsMethods.has(method);
  const credential=settingsData?caller.settingsToken:token;
  if(settings&&method.startsWith('plugin.')&&!settingsData)throw Error('INVALID_REQUEST');
  if(settingsData&&!credential)throw Error('BINDING_REQUIRED');
  const opts={signal,...credential&&{token:credential}};
  const get=(path:string)=>client.call(path,'GET',undefined,opts);
  const post=(path:string,body:unknown)=>client.call(path,'POST',body,opts);
  const pathId=()=>providerId.split('/').map(segment).join('/');
  if(method==='assets.get'||method==='assets.read'||method==='assets.write')
    return dispatchAssets(client,sid,caller,method,value,opts);
  const input=methods[method].parse(value);
  if(method==='runData.get'||method==='runData.query'){
    const target=methods[method].parse(value);
    if(settings){
      if(!target.sessionId)throw Error('SESSION_REQUIRED');
      return post('/plugins/'+pathId()+'/run-data/'+method.slice(8),target);
    }
    if('sessionId' in target)throw Error('INVALID_REQUEST');
  }
  if(method.startsWith('plugin.')){
    if(providerType!=='plugin'||(sid&&!token))throw Error('PLUGIN_REQUIRED');
    return post('/plugins/'+pathId()+'/data/'+method.slice(7)+query({sessionId:sid}),input);
  }
  if(!sid&&providerType==='world'&&(method==='state.query'||method==='state.update'))
    return post('/worlds/'+segment(providerId)+'/state/'+method.slice(6),input);
  if(!sid&&!method.startsWith('models.'))throw Error('SESSION_REQUIRED');
  const S=sid?'/sessions/'+segment(sid):'',threads=S+'/threads';
  const T=(id='main')=>threads+'/'+segment(id);
  const R=(t:string|undefined,id:string)=>T(t)+'/runs/'+segment(id);
  if(method.startsWith('agent.')&&providerType!=='platform'&&!token)throw Error('BINDING_REQUIRED');
  if((method.startsWith('runData.')||method.startsWith('media.'))&&!token)throw Error('BINDING_REQUIRED');
  switch(method){
    case 'agent.run':{
      const {threadId,...body}=methods[method].parse(value);
      // The platform composer follows history via session notifications.
      const observe:Receive=providerType==='platform'?(event,data)=>{if(event==='accepted')progress(event,data);}:progress;
      return infer(client,'run',T(threadId)+'/runs',body,{...opts,trace},observe);
    }
    case 'agent.execute':case 'agent.complete':{
      const mode=method==='agent.execute'?'execute':'complete';
      return infer(client,mode,'/agent/'+mode,{...input,sessionId:sid},{...opts,trace},progress);
    }
    case 'threads.create':return post(threads,input);
    case 'threads.list':return get(threads+query(input));
    case 'threads.get':case 'threads.delete':return client.call(T(methods[method].parse(value).id),method==='threads.get'?'GET':'DELETE',undefined,opts);
    case 'runs.deleteTail':{
      const {threadId,runId}=methods[method].parse(value);
      return client.call(T(threadId)+'/runs/tail'+query({runId}),'DELETE',undefined,opts);
    }
    case 'contexts.list':case 'contexts.detail':{
      if(providerType!=='platform'||caller.scope!=='platform')throw Error('INVALID_CALLER');
      if(method==='contexts.list'){
        const {threadId,tool}=methods[method].parse(value);
        return get(T(threadId)+'/contexts'+(tool?query(tool):''));
      }
      const {threadId,entryId}=methods[method].parse(value);
      return get(T(threadId)+'/contexts/'+segment(entryId));
    }
    case 'runs.toolDetail':{
      if(providerType!=='platform'||caller.scope!=='platform')throw Error('INVALID_CALLER');
      const {threadId,runId,...query}=methods[method].parse(value);
      return post(R(threadId,runId)+'/tool-details',query);
    }
    case 'runs.query':{
      const {threadId,...q}=methods[method].parse(value);return get(T(threadId)+'/runs'+query(q));
    }
    case 'runs.get':case 'runs.stop':{
      const {threadId,runId}=methods[method].parse(value),path=R(threadId,runId);
      return method==='runs.stop'?post(path+'/stop',{}).then(()=>undefined):get(path);
    }
    case 'threads.usage':return get(T(methods[method].parse(value).threadId)+'/usage');
    case 'runData.query':{
      const {threadId,...body}=methods[method].parse(value);
      return post(T(threadId)+'/runs/data/query',body);
    }
    case 'runData.get':case 'runData.set':case 'runData.delete':{
      const {threadId,runId,...body}=methods[method].parse(value);
      return post(R(threadId,runId)+'/data/'+method.slice(8),body);
    }
    case 'state.latestRunSnapshot':case 'state.previousRunSnapshot':
    case 'state.query':case 'state.update':return post(S+'/world/state/'+method.slice(6),input);
    case 'models.list':return client.call<{items:{id:string;name:string;providerId:string;modelId:string;taskTags:string[];thinkingLevels:ThinkingLevel[]}[];hasMore:boolean;nextCursor:string|null}>(
      '/api-model-configs'+query(input),'GET',undefined,opts).then(({items,hasMore,nextCursor})=>({hasMore,nextCursor,
        items:items.map(({id,name,providerId,modelId,taskTags,thinkingLevels})=>({id,name,providerId,modelId,taskTags,thinkingLevels}))}));
    case 'models.describe':return get('/api-model-configs/'+segment(methods[method].parse(value).modelConfigId)+'/parameters?operation=tts');
    case 'media.image':case 'media.tts':return post('/capabilities/'+method.slice(6),input);
    default:throw Error('UNKNOWN_METHOD');
  }
}
