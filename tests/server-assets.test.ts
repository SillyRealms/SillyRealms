import type {AssetSources} from '@sillyrealms/contracts/assets';
import {expect,it} from 'vitest';
import {truncate} from 'node:fs/promises';
import {join} from 'node:path';
import {buffer} from 'node:stream/consumers';
import {ZipFile} from '@sillyrealms/server/testing';
import {card,choice} from './fixtures/world.js';
import {shopFixture} from './fixtures/shop.js';
import {installZip,pack} from './fixtures/plugins/index.js';
import {service} from './fixtures/server.js';

const uri='assets/data.json',source='demo/test';
async function setup(){
  let allowed=true;
  const {request,call,options}=await service(undefined,async()=>allowed);
  async function install(version:string,text:string){
    const zip=new ZipFile(),body=buffer(zip.outputStream),world=card();
    world.data.publication.release.version=version;
    Object.assign(world.data,{resources:[{type:'files',items:[{id:'x',asset:'sr-asset://assets/missing.bin',prompt:'x'}]}]});
    zip.addBuffer(Buffer.from(JSON.stringify(world)),'world.json');
    zip.addBuffer(Buffer.from(text),uri);
    zip.end();
    const bytes=await body;
    const {conflict}=await call('/worlds/import','POST',bytes);
    if(conflict)await call('/worlds/import?decision='+encodeURIComponent(JSON.stringify({
      action:'replace',token:conflict.token,targetId:world.data.id,
    })),'POST',bytes);
  }
  await install('2.0.0','"world"');
  const session='/sessions/'+(await call('/world-sessions','POST',choice)).sessionId;
  const files=Object.fromEntries(Array.from({length:200},(_,i)=>['assets/nested/'+i+'.bin',String(i)]));
  await installZip(call,await pack(undefined,undefined,{...files,[uri]:'"plugin"'}));
  const {ui}=await call(session+'/ui');
  const version=ui.find((r:{providerId:string})=>r.providerId===source).version;
  const [component]=await call(session+'/ui/components','POST',{providerType:'plugin',providerId:source,version,
    components:[{id:'Demo',path:'components/Scene.tsx'}]});
  const headers={'X-SR-Binding':component.binding.token};
  const get=(input:object)=>call(session+'/assets/get','POST',input,headers);
  const read=(input:object)=>request(session+'/assets/read','POST',input,headers);
  const write=(value:string)=>call('/assets/plugins/demo/test/'+uri,'POST',Buffer.from(JSON.stringify(value)),headers);
  async function target(providerType:'plugin'|'world',providerId:string){
    const rows:AssetSources=await get({});
    const row=rows.find(r=>r.providerType===providerType&&r.providerId===providerId)!;
    return {providerType,providerId,expectedVersion:row.version};
  }
  const plugin=await target('plugin',source),world=await target('world','demo');
  return {session,call,request,get,read,write,headers,install,plugin,world,target,options,deny:()=>{allowed=false;}};
}

it('pins package and upload selections across overwrites, ranges, revisions and authorization changes',async()=>{
  const {request,get,read,write,headers,install,world:worldRef,plugin:pluginRef,target,deny,session}=await setup();
  expect(await get({})).toMatchObject([{providerType:'world',providerId:'demo',version:'1'},{providerType:'plugin',providerId:source}]);
  const world=await get({...worldRef,uri});
  const plugin=await get({...pluginRef,uri});
  const saved=await write('upload');
  expect((await get(pluginRef)).items[0]).toEqual(plugin);
  expect((await get({...pluginRef,uri})).url).toBe(saved.url);
  expect((await get({...pluginRef,uri:saved.uri})).url).toBe(saved.url);
  for(const [asset,content] of [[world,'"world"'],[plugin,'"plugin"'],[saved,'"upload"']]){
    expect(asset).toMatchObject({uri:'sr-asset://'+uri,mimeType:'application/json',size:content.length});
    expect(asset.url).not.toContain(headers['X-SR-Binding']);
    const res=await request(asset.url);
    expect(await res.text()).toBe(content);
    expect(await (await read({...asset.providerType==='world'?worldRef:pluginRef,uri,url:asset.url})).text()).toBe(content);
    expect((await request(asset.url,'HEAD')).headers.get('Content-Length')).toBe(String(content.length));
    expect((await request(asset.url,'GET',undefined,{'If-None-Match':res.headers.get('ETag')!})).status).toBe(304);
    expect((await request(asset.url,'GET',undefined,{Range:'bytes=1-2'})).status).toBe(206);
    expect((await request(asset.url,'GET',undefined,{Range:'bytes=99-'})).status).toBe(416);
  }
  expect((await request(session+'/assets/get','POST',{})).status).toBe(403);
  expect((await request(session+'/assets/read','POST',{uri})).status).toBe(403);
  expect((await request(world.url+'x')).status).toBe(403);
  expect((await read({...pluginRef,uri,url:world.url})).ok).toBe(false);
  expect(await (await read({...pluginRef,uri,url:plugin.url})).text()).toBe('"plugin"');
  await write('second');
  expect((await request(saved.url)).status).toBe(409);
  expect((await read({...pluginRef,uri,url:saved.url})).status).toBe(409);
  expect(await (await read({...pluginRef,uri})).text()).toBe('"second"');
  await install('2.0.0','"new"');
  expect((await request(world.url)).status).toBe(409);
  await expect(get({...worldRef,uri})).rejects.toThrow('ASSET_REVISION_CONFLICT');
  const next=await get({...await target('world','demo'),uri});
  await install('1.0.0','"older"');
  expect((await request(next.url)).status).toBe(409);
  expect(await (await read({...await target('world','demo'),uri})).text()).toBe('"older"');
  const writes=await Promise.all(['concurrent-a','concurrent-b'].map(write));
  const current=await get({...pluginRef,uri});
  expect(writes.filter(w=>w.url===current.url)).toHaveLength(1);
  for(const [i,w] of writes.entries()){
    const response=await request(w.url);
    if(w.url===current.url)expect(await response.text()).toBe(JSON.stringify(i?'concurrent-b':'concurrent-a'));
    else expect(response.status).toBe(409);
  }
  deny();
  expect((await request(plugin.url)).status).toBe(403);
  expect((await read({...pluginRef,uri})).status).toBe(403);
});
it('paginates only package files and rejects unsafe lookups, stale cursors and disabled instances',async()=>{
  const {get,read,write,request,call,plugin,world}=await setup();
  await write('different');
  const first=await get(plugin),second=await get({...plugin,cursor:first.nextCursor});
  const last=await get({...plugin,cursor:second.nextCursor});
  expect([first.items.length,second.items.length,last.items.length,last.nextCursor]).toEqual([100,100,1,null]);
  expect(await (await request(first.items[0].url)).text()).toBe('"plugin"');
  expect(await get({...world,uri:'assets/missing.bin'})).toBeNull();
  expect(await (await read({...world,uri:'assets/missing.bin'})).json()).toMatchObject({errorCode:'ASSET_NOT_FOUND'});
  await expect(get({...world,cursor:first.nextCursor})).rejects.toThrow('ASSET_REVISION_CONFLICT');
  await expect(get({...plugin,uri,cursor:first.nextCursor})).rejects.toThrow('INVALID_REQUEST');
  await expect(get({...plugin,providerId:'demo/unknown'})).rejects.toThrow('ASSET_SOURCE_NOT_FOUND');
  for(const uri of ['https://example.com','assets/../foo','assets/sr-stage-npm.cjs','assets/a%2Fb','components/Test.tsx']){
    await expect(get({...plugin,uri})).rejects.toThrow('INVALID_ASSET_PATH');
  }
  await call('/plugins/'+source+'/enabled','PATCH',{enabled:false});
  expect((await request(first.items[0].url)).ok).toBe(false);
  await call('/plugins/'+source+'/enabled','PATCH',{enabled:true});
  expect((await request(first.items[0].url)).ok).toBe(false);
});

it('streams a range of a large package file but refuses to materialize it as a Blob',async()=>{
  const {options,request,read,get,world}=await setup();
  await truncate(join(options.dataRoot,'worlds','demo','2.0.0',uri),100_000_001);
  const large=await get({...world,uri});
  expect(large.size).toBe(100_000_001);
  const part=await request(large.url,'GET',undefined,{Range:'bytes=0-6'});
  expect(part.status).toBe(206);
  expect(await part.text()).toBe('"world"');
  expect(await (await read({...world,uri,url:large.url})).json()).toMatchObject({errorCode:'ASSET_TOO_LARGE'});
});

it('lists sources independently of UI and invalidates inactive package tickets across reactivation',async()=>{
  const {get,call,read,request,target,session}=await setup();
  const id='demo/art';
  await installZip(call,await pack({id,name:'Art',version:'1.0.0',specVersion:'0.4',pages:{settings:'components/Setting.tsx'}},'',{[uri]:'"art"'}));
  expect(await get({})).toEqual(expect.arrayContaining([expect.objectContaining({providerType:'plugin',providerId:id}),
    expect.objectContaining({providerType:'world',providerId:'demo'})]));
  expect((await call(session+'/ui')).ui.map((r:{providerId:string})=>r.providerId)).toEqual([source]);
  const ref=await target('plugin',id);
  const file=await get({...ref,uri});
  expect(await (await read({...ref,uri,url:file.url})).text()).toBe('"art"');
  await call('/plugins/'+id+'/enabled','PATCH',{enabled:false});
  expect((await request(file.url)).ok).toBe(false);
  await expect(get({...ref,uri})).rejects.toThrow('ASSET_SOURCE_NOT_FOUND');
  await call('/plugins/'+id+'/enabled','PATCH',{enabled:true});
  expect((await request(file.url)).status).toBe(409);
  expect(await (await read({...await target('plugin',id),uri})).text()).toBe('"art"');
});

it('pins introduction source requests to one current revision without creating a session',async()=>{
  const {call,request}=await service();
  const {id,revision}=await call('/worlds/import','POST',await shopFixture());
  const path='/worlds/'+id,source=path+'/ui/component-sources?id=Intro';
  for(const suffix of ['','&expectedRevision=0','&expectedRevision=1.5','&expectedRevision=1&expectedRevision=2']){
    expect((await request(source+suffix)).status).toBe(400);
  }
  const current=source+'&expectedRevision='+revision;
  const [intro]=await call(current);
  expect(intro.files['components/Intro.tsx']).toContain('Introduction');
  const next=await call(path,'PATCH',{expectedRevision:revision,name:'Updated'});
  const stale=await request(current);
  expect(stale.status).toBe(409);
  expect(await stale.json()).toMatchObject({errorCode:'WORLD_CONFLICT',data:null});
  expect(await call(source+'&expectedRevision='+next.revision)).toEqual([intro]);
  expect((await call('/world-sessions')).items).toEqual([]);
});
