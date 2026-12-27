import {expect,it,vi} from 'vitest';
import {testModelConnection} from './connection-test.js';

const usage={inputTokens:10,outputTokens:2,totalTokens:12,cacheReadTokens:0,cacheWriteTokens:0};
const result={providerId:'local',modelId:'demo',connected:true,durationMs:42,usage};

it('tests only the requested saved configuration and validates usage without a browser',async()=>{
  const controller=new AbortController();
  const request=vi.fn(async()=>result);
  expect(await testModelConnection('a/b?',request,controller.signal)).toEqual(result);
  expect(request.mock.calls).toEqual([['/api-model-configs/a%2Fb%3F/test',{method:'POST',signal:controller.signal}]]);
  for(const data of [null,{...result,connected:false},{...result,usage:{...usage,totalTokens:-1}}]){
    await expect(testModelConnection('id',async()=>data)).rejects.toThrow();
  }
});

it('stops before the request or ignores a late response after cancellation',async()=>{
  const controller=new AbortController();
  const request=vi.fn(async()=>{controller.abort();return result;});
  await expect(testModelConnection('id',request,controller.signal)).rejects.toMatchObject({name:'AbortError'});
  await expect(testModelConnection('id',request,controller.signal)).rejects.toMatchObject({name:'AbortError'});
  expect(request).toHaveBeenCalledTimes(1);
});
