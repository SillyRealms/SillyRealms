import {resolve} from 'node:path';
import {expect,it,onTestFinished,vi} from 'vitest';
import {launch,start} from './fixtures/server.js';

async function workspace(){
  const options=await launch({assetRoot:resolve('apps/server/dist/bootstrap'),update:{
    build:{version:'0.1.0',platform:'mac-arm64',publicKey:'test-key'},install:async()=>{throw Error('not expected');},
  }});
  return async()=>{
    const running=await start(options);
    onTestFinished(running.close);
    async function call(route:string,payload?:object,headers?:Record<string,string>){
      const response=await running.fetch(new Request(options.webOrigin+'/api/v1/'+route,{
        headers:{origin:options.webOrigin,'content-type':'application/json',...headers},
        ...payload&&{method:'POST',body:JSON.stringify(payload)},
      }));
      const result=JSON.parse(await response.text());
      return result.success?result.data:result.errorCode;
    }
    return {call,...running};
  };
}
function clockAndNetwork(){
  const clock=vi.spyOn(Date,'now').mockReturnValue(1_800_000_000_000);
  const get=vi.spyOn(globalThis,'fetch').mockImplementation(async url=>{
    const path=String(url);
    if(path.includes('/releases?per_page='))return Response.json([]);
    if(!path.endsWith('/releases/latest'))throw Error('Unexpected URL');
    return Response.json({id:123,url:path.replace(/latest$/,'123'),draft:false,prerelease:false,tag_name:'v9.0.0'});
  });
  onTestFinished(()=>{clock.mockRestore();get.mockRestore();});
  return {get,clock};
}

it('checks one Release per plugin and one page for the app, and serves both from disk after restart',async()=>{
  const boot=await workspace();
  const {get,clock}=clockAndNetwork();
  const first=await boot();
  first.ready();
  first.ready();
  const {items}=await first.call('plugins');
  expect(items.length).toBeGreaterThan(0);
  expect(await first.call('app-update?wait=1')).toMatchObject({phase:'empty',checkedAt:Date.now()});
  await expect.poll(async()=>(await first.call('plugins')).items.filter((p:{newRelease:unknown})=>p.newRelease).length).toBe(items.length);
  expect(get).toHaveBeenCalledTimes(items.length+1);
  await first.close();
  get.mockClear();
  clock.mockReturnValue(Date.now()+86_400_000);
  const next=await boot();
  next.ready();
  expect((await next.call('app-update?wait=1')).phase).toBe('empty');
  expect((await next.call('plugins')).items[0].newRelease.version).toBe('9.0.0');
  expect(get).not.toHaveBeenCalled();
  expect(await next.call('plugins/updates/check',{url:'https://example.com'})).toBe('INVALID_REQUEST');
  expect(await next.call('plugins/updates/check',{}, {'x-sr-binding':'forged'})).toBe('INVALID_BINDING');
  expect(get).not.toHaveBeenCalled();
  expect(await next.call('plugins/updates/check',{})).toMatchObject({checked:items.length,newer:items.length});
  expect(get).toHaveBeenCalledTimes(items.length);
  await next.close();
  get.mockClear();
  clock.mockReturnValue(Date.now()+1);
  const last=await boot();
  last.ready();
  expect(await last.call('app-update?wait=1')).toMatchObject({phase:'empty',checkedAt:Date.now()});
  expect(get.mock.calls.map(([url])=>url)).toEqual(['https://api.github.com/repos/SillyRealms/SillyRealms/releases?per_page=100&page=1']);
});

it.each(['plugins','app'])('shares a %s rate limit with the other service and online preflight across restarts',async domain=>{
  const boot=await workspace();
  const {get,clock}=clockAndNetwork();
  const first=await boot();
  const {items}=await first.call('plugins');
  const retryAt=Date.now()+90000;
  get.mockImplementation(async()=>new Response(null,{status:429,headers:{'retry-after':'90'}}));
  if(domain==='plugins')expect(await first.call('plugins/updates/check',{})).toMatchObject({retryAt,skipped:items.length});
  else expect(await first.call('app-update/check',{})).toMatchObject({error:'rate',retryAt});
  const calls=get.mock.calls.length;
  expect(await first.call('plugins/updates/check',{})).toMatchObject({retryAt,skipped:items.length});
  expect(await first.call('app-update/check',{})).toMatchObject({error:'rate',retryAt});
  expect(await first.call('plugins/inspect',{url:'https://github.com/demo/valid'})).toBe('GITHUB_RATE_LIMIT');
  await first.close();
  const next=await boot();
  next.ready();
  expect((await next.call('plugins')).retryAt).toBe(retryAt);
  expect(await next.call('app-update?wait=1')).toMatchObject({error:'rate',retryAt});
  expect(get).toHaveBeenCalledTimes(calls);
  clock.mockReturnValue(retryAt);
  get.mockResolvedValueOnce(Response.json([]));
  expect(await next.call('app-update/check',{})).toMatchObject({phase:'empty'});
  expect(get).toHaveBeenCalledTimes(calls+1);
  expect((await next.call('plugins')).retryAt).toBeUndefined();
});
