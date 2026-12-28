import {expect,it,vi} from 'vitest';
import type {Method} from '@sillyrealms/contracts/frame';
import type {Client} from '../transport/http.js';
import {dispatch,type Caller} from './sdk.js';

const plugin:Caller={ownerId:'demo/test',ownerKind:'plugin',providerId:'demo/test',scope:'scene'};
const platform:Caller={ownerId:'platform',ownerKind:'platform',providerId:'platform',scope:'platform'};
const uri='assets/map.png';
it('isolates bound file operations from management and limits settings to known local URIs',async()=>{
  const request=vi.fn().mockResolvedValue(new Response(null,{headers:{'Content-Type':'image/png','Content-Length':'42'}}));
  const client={request,call:vi.fn(),api:'https://local/api/v1'} as unknown as Client;
  const invoke=(sid:string|null,owner:Caller,method:Method,input:unknown)=>
    dispatch(client,sid,owner,method,input,new AbortController().signal,()=>{});
  for(const [method,input] of [['assets.get',{}],['assets.get',{uri,source:'world'}],['assets.read',{uri}],
    ['assets.write',{path:uri,bytes:new ArrayBuffer(1)}]] as const){
    expect(()=>invoke('s',plugin,method,input)).toThrow('BINDING_REQUIRED');
    expect(()=>invoke('s',platform,method,input)).toThrow('INVALID_CALLER');
    expect(()=>invoke(null,plugin,method,input)).toThrow('SESSION_REQUIRED');
  }
  expect(()=>invoke('s',{...plugin,token:'token'},'contexts.list',{threadId:'main'})).toThrow('INVALID_CALLER');
  expect(request).not.toHaveBeenCalled();
  expect(client.call).not.toHaveBeenCalled();
  expect(await invoke(null,plugin,'assets.get',{uri})).toEqual({uri:'sr-asset://'+uri,source:plugin.ownerId,
    url:client.api+'/assets/plugins/demo/test/'+uri,mimeType:'image/png',size:42});
  expect(request.mock.calls[0]?.[1]).toBe('HEAD');
});
