import {expect,it,vi} from 'vitest';
import type {Method} from '@sillyrealms/contracts/frame';
import type {Client} from '../transport/http.js';
import {dispatch,type Caller} from './sdk.js';

const plugin:Caller={providerType:'plugin',providerId:'demo/test',scope:'scene'};
const platform:Caller={providerType:'platform',providerId:'',scope:'platform'};
const uri='assets/map.png';
it('isolates bound file operations from management and limits settings to known local URIs',async()=>{
  const request=vi.fn().mockResolvedValue(new Response(null,{headers:{'Content-Type':'image/png','Content-Length':'42'}}));
  const client={request,call:vi.fn(),api:'https://local/api/v1'} as unknown as Client;
  const invoke=(sid:string|null,owner:Caller,method:Method,input:unknown)=>
    dispatch(client,sid,owner,method,input,new AbortController().signal,()=>{});
  for(const [method,input] of [['assets.get',{}],['assets.get',{uri,providerType:'world',providerId:'w'}],['assets.read',{uri}],
    ['assets.write',{path:uri,bytes:new ArrayBuffer(1)}]] as const){
    await expect(invoke('s',plugin,method,input)).rejects.toThrow('BINDING_REQUIRED');
    await expect(invoke('s',platform,method,input)).rejects.toThrow('INVALID_CALLER');
    await expect(invoke(null,plugin,method,input)).rejects.toThrow('SESSION_REQUIRED');
  }
  expect(()=>invoke('s',{...plugin,token:'token'},'contexts.list',{threadId:'main'})).toThrow('INVALID_CALLER');
  expect(request).not.toHaveBeenCalled();
  expect(client.call).not.toHaveBeenCalled();
  expect(await invoke(null,plugin,'assets.get',{uri})).toEqual({uri:'sr-asset://'+uri,providerType:'plugin',providerId:plugin.providerId,
    url:client.api+'/assets/plugins/demo/test/'+uri,mimeType:'image/png',size:42});
  expect(request.mock.calls[0]?.[1]).toBe('HEAD');
});

it('binds only the six settings data calls and rejects implicit or redirected targets before transport',async()=>{
  const call=vi.fn().mockResolvedValue({items:[]}),request=vi.fn().mockResolvedValue(new Response(null));
  const client={call,request,api:'https://example.test/api/v1'} as unknown as Client;
  const settings={...plugin,settingsToken:'settings'};
  const invoke=(method:Method,value:unknown,owner:Caller=settings,sid:string|null=null)=>
    dispatch(client,sid,owner,method,value,new AbortController().signal,()=>{});
  const group={scope:'prefs',scopeId:''},address={...group,key:'key'};
  const target={sessionId:'s',key:'key'},single={...target,runId:'r'};
  expect(()=>invoke('plugin.get',address,plugin)).toThrow('BINDING_REQUIRED');
  expect(()=>invoke('runData.query',target,plugin)).toThrow('BINDING_REQUIRED');
  expect(()=>invoke('runData.query',{key:'key'})).toThrow('SESSION_REQUIRED');
  expect(()=>invoke('runData.get',single,{...plugin,token:'session'},'s')).toThrow('INVALID_REQUEST');
  for(const [method,input] of [['runData.set',{key:'k',runId:'r',value:null}],['runData.delete',{key:'k',runId:'r'}],
    ['runs.query',{}],['runs.get',{runId:'r'}],['runs.deleteTail',{runId:'r'}],['runs.stop',{runId:'r'}]] as const){
    expect(()=>invoke(method,input)).toThrow('SESSION_REQUIRED');
  }
  expect(call).not.toHaveBeenCalled();
  for(const [method,input] of [['plugin.get',address],['plugin.list',group],['plugin.set',{...address,value:false}],
    ['plugin.delete',address],['runData.get',single],['runData.query',target]] as const){
    await invoke(method,input);
    const path=method.replace('plugin.','data/').replace('runData.','run-data/');
    expect(call).toHaveBeenLastCalledWith('/plugins/demo/test/'+path,'POST',input,expect.objectContaining({token:'settings'}));
  }
  await invoke('models.list',{});
  await invoke('assets.get',{uri});
  expect(call.mock.calls.at(-1)?.[3]).not.toHaveProperty('token');
  expect(request.mock.calls.at(-1)?.[3]).not.toHaveProperty('token');
});
