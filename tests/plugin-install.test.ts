import {it,onTestFinished,expect,vi} from 'vitest';
import {type Running} from '@sillyrealms/server';
import {join} from 'node:path';
import {readdir,rename,writeFile} from 'node:fs/promises';
import {launch,service,sse,start,stream} from './fixtures/server.js';
import {manifest,pack,installZip} from './fixtures/plugins/index.js';
import {archive,releases} from './fixtures/plugins/github.js';

const check='/plugins/updates/check';
const day=86_400_000;
function clockAtInstall(){
  const now=Date.now(),clock=vi.spyOn(Date,'now').mockReturnValue(now);
  onTestFinished(()=>{clock.mockRestore();});
  return (elapsed:number)=>clock.mockReturnValue(now+elapsed);
}

it('rejects direct upload and unsafe destinations, claims a pinned Release once, then switches channels',async()=>{
  const {state,requests,downloads,url}=releases();
  const {call,request}=await service();
  const inspect='/plugins/inspect',install='/plugins/install';
  expect((await request(install,'POST',await pack())).status).toBe(400);
  for(const address of ['http://github.com/a/b',url+'/tree/main',url+'?x=1',url+'#test','https://github.com:443/a/b',
    'https://github.com@localhost/a/b','https://github.com/a/..','https://github.com/a/%2f']){
    await expect(call(inspect,'POST',{url:address})).rejects.toThrow('GITHUB_INVALID_URL');
  }
  expect(requests).toHaveLength(0);
  state.code=404;
  await expect(call(inspect,'POST',{url})).rejects.toThrow('GITHUB_NO_RELEASE');
  state.code=200;
  state.draft=true;
  await expect(call(inspect,'POST',{url})).rejects.toThrow('GITHUB_NO_RELEASE');
  state.draft=false;state.prerelease=true;
  await expect(call(inspect,'POST',{url})).rejects.toThrow('GITHUB_NO_RELEASE');
  state.prerelease=false;state.tag='v9.1.2';
  await expect(call(inspect,'POST',{url})).rejects.toThrow('GITHUB_INVALID_TAG');
  state.tag='';state.version='1.0.0-beta.1';
  await expect(call(inspect,'POST',{url})).rejects.toThrow('GITHUB_INVALID_TAG');
  state.version='1.0.0';state.location='https://untrusted.example/file.zip';
  await expect(call(inspect,'POST',{url})).rejects.toThrow('GITHUB_REDIRECT');
  expect(requests.some(r=>r.includes('untrusted.example'))).toBe(false);
  state.location='';
  requests.length=downloads.length=0;
  const preview=await call(inspect,'POST',{url:url+'.git'});
  const pinned={repository:state.repo,releaseId:String(state.releaseId),assetId:String(state.assetId),sha256:state.sha256};
  expect(preview).toMatchObject({operation:'install',source:'github',...pinned,notes:state.notes});
  expect(preview).not.toHaveProperty('commit');
  expect(requests).toEqual(['https://api.github.com/repos/alice/demo','https://api.github.com/repos/alice/demo/releases/latest',
    url+'/releases/download/v1.0.0/alice--demo-1.0.0.zip']);
  const n=requests.length;
  state.version='2.0.0';state.releaseId++;state.assetId++;
  const claim={installId:preview.installId};
  const results=await Promise.all([request(install,'POST',claim),request(install,'POST',claim)]);
  expect(results.map(r=>r.status).sort()).toEqual([201,409]);
  expect(requests.length).toBe(n);
  expect(downloads).toHaveLength(1);
  expect(downloads[0]).toBeGreaterThan(0);
  const path='/plugins/'+state.id;
  const get=async()=>(await call('/plugins')).items.find((v:{id:string})=>v.id===state.id);
  expect(await get()).toMatchObject({version:'1.0.0',enabled:true,instanceId:expect.any(String)});
  expect((await get()).github).toEqual(pinned);
  const key={scope:'settings',scopeId:'',key:'theme'};
  await call(path+'/data/set','POST',{...key,value:'night'});
  await call(path+'/enabled','PATCH',{enabled:false});
  const next=await call(path+'/inspect','POST',{});
  expect(next.operation).toBe('upgrade');
  await call(install,'POST',{installId:next.installId});
  expect(await get()).toMatchObject({enabled:false,version:'2.0.0',source:'github'});
  expect((await get()).newRelease).toBeUndefined();
  state.repositoryId++;
  await expect(call(path+'/inspect','POST',{})).rejects.toThrow('PLUGIN_ORIGIN_CONFLICT');
  state.repositoryId--;
  const local=await archive({'root/manifest.json':JSON.stringify({...state.manifest(),version:'1.0.0-rc.1'}),
    'root/components/Settings.tsx':'export default ()=>null;'});
  await expect(call(path+'/inspect','POST',local)).rejects.toThrow('PLUGIN_ORIGIN_CONFLICT');
  const change=await call(inspect,'POST',local);
  expect(change).toMatchObject({operation:'replace',versionChange:-1});
  await call(install,'POST',{installId:change.installId});
  expect(await get()).toMatchObject({enabled:false,source:'local',version:'1.0.0-rc.1'});
  expect((await get()).github).toBeUndefined();
  await call(path+'/enabled','PATCH',{enabled:true});
  expect(await call(path+'/data/get','POST',key)).toMatchObject({value:'night'});
  await call(path+'/enabled','PATCH',{enabled:false});
  await expect(call(path+'/inspect','POST',await pack())).rejects.toThrow('PLUGIN_ID_MISMATCH');
  state.repo='bob/demo';state.repositoryId++;
  await expect(call(inspect,'POST',{url:'https://github.com/'+state.repo})).rejects.toThrow('GITHUB_PLUGIN_ID_MISMATCH');
  expect(await get()).toMatchObject({enabled:false,source:'local',version:'1.0.0-rc.1'});
  state.repo=state.id;
  const another=await call(inspect,'POST',{url});
  expect(another.operation).toBe('replace');
  await call(install,'POST',{installId:another.installId});
  expect(await get()).toMatchObject({enabled:false,source:'github',github:{repository:state.repo}});
  await call(path+'/enabled','PATCH',{enabled:true});
  expect(await call(path+'/data/get','POST',key)).toMatchObject({value:'night'});
  expect((await get()).newRelease).toBeUndefined();
});

it('expires, cancels and invalidates stale previews without changing the published package or a shared preset',async()=>{
  const {call,options}=await service();
  const zip=await pack(),preview=()=>call('/plugins/inspect','POST',zip);
  const confirm=(installId:string)=>call('/plugins/install','POST',{installId});
  const old=await preview();
  const clock=vi.spyOn(Date,'now').mockReturnValue(old.expiresAt);
  try{await expect(confirm(old.installId)).rejects.toThrow('PLUGIN_CONFIRMATION_EXPIRED');}finally{clock.mockRestore();}
  const cancelled=await preview();
  await call('/plugins/inspect/'+cancelled.installId,'DELETE');
  await expect(confirm(cancelled.installId)).rejects.toThrow('PLUGIN_CONFIRMATION_EXPIRED');
  const a=await preview(),b=await preview();
  await expect(preview()).rejects.toThrow('PLUGIN_INSTALL_BUSY');
  expect((await confirm(a.installId)).item).toMatchObject({source:'local',enabled:true,instanceId:expect.any(String)});
  await expect(confirm(b.installId)).rejects.toThrow('PLUGIN_INSTALL_CONFLICT');
  const c=await preview();
  expect(c).toMatchObject({operation:'reinstall',agentChanges:[{revision:1}]});
  const path='/agent-definitions/items/'+encodeURIComponent('plugin:'+manifest.id+'#story');
  const current=await call(path);
  await call(path,'PUT',{definition:{...current.definition,name:'Edited'},expectedRevision:current.revision});
  await expect(confirm(c.installId)).rejects.toThrow('PLUGIN_PRESET_CONFLICT');
  expect((await call(path)).definition.name).toBe('Edited');
  expect((await readdir(join(options.dataRoot,'plugins'))).filter(n=>n.startsWith('.install-'))).toEqual([]);
});

it('records an online install, then checks disabled plugins only after 24h and restores the result across restarts',async()=>{
  const {state,requests,url,downloads}=releases();
  const advance=clockAtInstall();
  const options=await launch();
  let app:Running=await start(options);
  onTestFinished(()=>app.close());
  async function call(path:string,method='GET',data?:unknown){
    const response=await app.fetch(new Request(options.webOrigin+'/api/v1'+path,{method,headers:{'Content-Type':'application/json',Origin:options.webOrigin},
      ...data!==undefined&&{body:JSON.stringify(data)}}));
    const result=JSON.parse(await response.text());
    if(!result.success)throw Error(result.errorCode);
    return result.data;
  }
  const path='/plugins/'+state.id;
  const target=async()=>(await call('/plugins')).items.find((row:{id:string})=>row.id===state.id);
  const {installId}=await call('/plugins/inspect','POST',{url});
  await call('/plugins/install','POST',{installId});
  const installed=(await target()).github;
  await call(path+'/enabled','PATCH',{enabled:false});
  await app.close();
  requests.length=downloads.length=0;
  state.version='1.10.0';state.releaseId++;state.notes='Unverified notes';
  for(const elapsed of [day-1,day]){
    advance(elapsed);
    app=await start(options);
    app.ready();
    expect((await target()).newRelease).toBeUndefined();
    await app.close();
    expect(requests).toEqual([]);
  }

  advance(day+1);
  app=await start(options);
  expect(requests).toEqual([]);
  const notices=stream(await app.fetch(new Request(options.webOrigin+'/api/v1/plugins/updates')));
  expect(await notices.until('updates')).toEqual({count:0,reason:'snapshot'});
  app.ready();app.ready();
  expect(await notices.until('updates')).toEqual({id:state.id,count:1,reason:'upgrade'});
  const release={version:state.version,checkedAt:Date.now()};
  expect((await target()).newRelease).toEqual(release);
  expect(JSON.stringify(await target())).not.toContain(state.notes);
  expect(requests).toEqual(['https://api.github.com/repos/'+state.repo+'/releases/latest']);
  await call(path+'/enabled','PATCH',{enabled:true});
  expect((await target()).newRelease).toEqual(release);
  await notices.cancel();
  await app.close();

  advance(day+2);
  requests.length=0;
  app=await start(options);
  app.ready();
  expect((await target()).newRelease).toEqual(release);
  expect((await target()).github).toEqual(installed);
  expect(requests).toEqual([]);
  const notifications=stream(await app.fetch(new Request(options.webOrigin+'/api/v1/plugins/updates')));
  expect(await notifications.until('updates')).toEqual({count:1,reason:'snapshot'});
  state.version='1.11.0';state.releaseId++;
  expect(await call(check,'POST',{})).toEqual({total:1,checked:1,newer:1,failed:0,skipped:0});
  expect(await notifications.until('updates')).toEqual({id:state.id,count:1,reason:'upgrade'});
  expect((await target()).newRelease).toEqual({version:state.version,checkedAt:Date.now()});
  state.version='1.0.0';
  expect(await call(check,'POST',{})).toEqual({total:1,checked:1,newer:0,failed:0,skipped:0});
  expect(await notifications.until('updates')).toEqual({id:state.id,count:0,reason:'upgrade'});
  expect((await target()).newRelease).toBeUndefined();
  await notifications.cancel();
  expect(requests).toHaveLength(2);
  expect(downloads).toEqual([]);
});

it('does not renew checks on failure and does not use HTTP 404 as a current-version result',async()=>{
  const {state,requests,url}=releases();
  const advance=clockAtInstall();
  const {call,options,server}=await service();
  const {installId}=await call('/plugins/inspect','POST',{url});
  await call('/plugins/install','POST',{installId});
  state.version='2.0.0';
  await call(check,'POST',{});
  const success=(await call('/plugins')).items[0].newRelease;
  expect(success).toEqual({version:state.version,checkedAt:Date.now()});
  advance(day-1);
  state.code=503;
  expect(await call(check,'POST',{})).toMatchObject({total:1,checked:0,failed:1});
  expect((await call('/plugins')).items[0].newRelease).toEqual(success);
  await server.close();
  advance(day+1);
  state.version='3.0.0';state.code=200;
  requests.length=0;
  const next=await service(undefined,undefined,undefined,options);
  await expect.poll(async()=>(await next.call('/plugins')).items[0].newRelease?.version).toBe(state.version);
  expect(requests).toHaveLength(1);
  state.code=404;
  expect(await next.call(check,'POST',{})).toMatchObject({total:1,checked:0,failed:1});
  expect((await next.call('/plugins')).items[0].newRelease).toBeUndefined();
  await next.server.close();
  state.code=200;
  const last=await service(undefined,undefined,undefined,options);
  await expect.poll(async()=>(await last.call('/plugins')).items[0].newRelease?.version).toBe(state.version);
  expect(requests).toHaveLength(3);
});

it('only permits management to refresh installed GitHub plugins with an empty request',async()=>{
  const {requests,url}=releases();
  const {call,request}=await service();
  expect(await call(check,'POST',{})).toEqual({total:0,checked:0,newer:0,failed:0,skipped:0});
  await expect(call(check,'POST',{url})).rejects.toThrow('INVALID_REQUEST');
  await expect(call(check+'?url='+encodeURIComponent(url),'POST',{})).rejects.toThrow('INVALID_REQUEST');
  expect((await request(check,'POST',{}, {'X-SR-Binding':'invalid'})).status).toBe(403);
  expect(requests).toEqual([]);
});

it('reports actual download progress and releases a cancelled inspection without publishing the package',async()=>{
  const {state,downloads,url}=releases();
  const {call,request,options}=await service();
  const inspect=async()=>stream(await request('/plugins/inspect','POST',{url},sse));
  let stopped=false;
  state.beforeDownload=signal=>new Promise((_,reject)=>{
    signal.addEventListener('abort',()=>{stopped=true;reject(signal.reason);},{once:true});
  });
  const pending=await inspect();
  expect(await pending.until('progress')).toEqual({phase:'checking'});
  expect(await pending.until('progress')).toEqual({phase:'downloading'});
  await pending.cancel();
  await expect.poll(()=>stopped).toBe(true);
  state.beforeDownload=undefined;
  const inspected=await inspect();
  const {installId}=await inspected.until('result');
  expect(inspected.events.filter(e=>e.event==='progress').map(e=>e.data)).toEqual([
    {phase:'checking'},{phase:'downloading'},{phase:'downloading',bytes:downloads[0]},{phase:'verifying'},
  ]);
  expect((await call('/plugins')).items.some((p:{id:string})=>p.id===state.id)).toBe(false);
  await call('/plugins/inspect/'+installId,'DELETE');
  expect((await readdir(join(options.dataRoot,'plugins'))).filter(name=>name.startsWith('.install-'))).toEqual([]);
});

it('always rechecks identity and selects the current asset even if discovery saw another release',async()=>{
  const {state,requests,url,downloads}=releases();
  const {call}=await service();
  const {installId}=await call('/plugins/inspect','POST',{url});
  await call('/plugins/install','POST',{installId});
  state.version='1.1.0';state.releaseId++;
  const path='/plugins/'+state.id;
  await call(check,'POST',{});
  expect((await call('/plugins')).items[0].newRelease.version).toBe(state.version);

  requests.length=downloads.length=0;
  state.version='1.2.0';state.releaseId++;state.assetId++;
  state.wrapper='package/';
  state.location='https://release-assets.githubusercontent.com/assets/123?download=1';
  const next=await call(path+'/inspect','POST',{});
  expect(next).toMatchObject({operation:'upgrade',manifest:{version:state.version},sha256:state.sha256,
    releaseId:String(state.releaseId),assetId:String(state.assetId)});
  const base='https://api.github.com/repos/'+state.repo;
  expect(requests).toEqual([base,base+'/releases/latest',url+'/releases/download/v1.2.0/alice--demo-1.2.0.zip',state.location]);
  await call('/plugins/inspect/'+next.installId,'DELETE');
  state.repositoryId++;
  await expect(call(path+'/inspect','POST',{})).rejects.toThrow('PLUGIN_ORIGIN_CONFLICT');
  expect(downloads).toHaveLength(1);
  state.repositoryId--;
  state.assetId++;
  const moved=await call(path+'/inspect','POST',{});
  expect(moved.assetId).toBe(String(state.assetId));
  const before=requests.length;
  await call('/plugins/install','POST',{installId:moved.installId});
  expect(requests).toHaveLength(before);
  expect((await call('/plugins')).items[0].github.assetId).toBe(moved.assetId);
});

it('rejects missing, ambiguous or invalid Release assets before download and never falls back to source',async()=>{
  const {state,requests,url,downloads}=releases();
  const {call}=await service();
  const inspect=()=>call('/plugins/inspect','POST',{url});
  for(const count of [0,2]){
    state.assetCount=count;
    await expect(inspect()).rejects.toThrow('GITHUB_INVALID_ASSET');
  }
  state.assetCount=1;
  for(const asset of [{name:'demo.zip'},{state:'new'},{digest:undefined},{digest:'not-a-hash'},
    {browser_download_url:'https://untrusted.example/package.zip'},{browser_download_url:url+'/releases/download/v1.0.1/alice--demo-1.0.0.zip'}]){
    state.asset=asset;
    await expect(inspect()).rejects.toThrow('GITHUB_INVALID_ASSET');
  }
  state.asset={size:64*1024*1024+1};
  await expect(inspect()).rejects.toThrow('PLUGIN_SIZE_LIMIT');
  expect(downloads).toEqual([]);
  expect(new Set(requests)).toEqual(new Set(['https://api.github.com/repos/alice/demo','https://api.github.com/repos/alice/demo/releases/latest']));
  expect((await call('/plugins')).items).toHaveLength(0);
});

it('rejects a mismatched digest or byte count before unpacking and keeps REST accessible after CDN errors',async()=>{
  const {state,requests,url}=releases();
  const {call,options}=await service();
  const inspect=()=>call('/plugins/inspect','POST',{url});
  for(const asset of [{digest:'sha256:'+'0'.repeat(64)},{size:1},{size:2048}]){
    state.asset=asset;
    await expect(inspect()).rejects.toThrow('PLUGIN_DIGEST_MISMATCH');
  }
  state.asset={};
  state.downloadCode=403;
  await expect(inspect()).rejects.toThrow('GITHUB_REQUEST_FAILED');
  expect((await call('/plugins')).retryAt).toBeUndefined();
  state.downloadCode=200;
  state.code=403;
  await expect(inspect()).rejects.toThrow('GITHUB_ACCESS_DENIED');
  expect((await call('/plugins')).retryAt).toBeUndefined();
  state.code=200;
  const good=await inspect();
  await call('/plugins/inspect/'+good.installId,'DELETE');
  expect(requests.filter(href=>href.endsWith('/releases/latest'))).toHaveLength(6);
  expect((await readdir(join(options.dataRoot,'plugins'))).filter(n=>n.startsWith('.install-'))).toEqual([]);
});

it('discards delayed update results after a local replacement',async()=>{
  const {state,url,requests}=releases();
  const {call}=await service();
  const {installId}=await call('/plugins/inspect','POST',{url});
  await call('/plugins/install','POST',{installId});
  let release!:()=>void;
  const gate=new Promise<void>(resolve=>release=resolve);
  requests.length=0;
  state.delay=()=>gate;
  state.version='2.0.0';
  const checking=call(check,'POST',{});
  try{
    await expect.poll(()=>requests.length).toBe(1);
    await installZip(call,await pack({...manifest,id:state.id}));
  }finally{release();}
  expect(await checking).toMatchObject({checked:0,skipped:1});
  expect((await call('/plugins')).items[0]?.newRelease).toBeUndefined();
  expect((await call('/plugins')).items.some((v:{source:string})=>v.source==='github')).toBe(false);
  expect(await call(check,'POST',{})).toMatchObject({total:0});
  expect(requests).toHaveLength(1);
});

it('limits ambiguous and oversize archives and runs untrusted scripts only after confirmation',async()=>{
  const {call,options}=await service();
  const inspect=(zip:Buffer)=>call('/plugins/inspect','POST',zip);
  for(const files of [
    {'a/manifest.json':'{}','b/manifest.json':'{}'},
    {'a/manifest.json':'{}','extra.txt':'unexpected'},
    {'a/b/manifest.json':'{}'},
    {'manifest.json':'{}','other/manifest.json':'{}'},
  ])await expect(inspect(await archive(files))).rejects.toThrow('INVALID_PLUGIN_PACKAGE');
  await expect(inspect(await archive({'manifest.json':' '.repeat(256*1024+1)}))).rejects.toThrow('PLUGIN_SIZE_LIMIT');
  await installZip(call,await pack());
  const before=await call('/plugins');
  const {installId}=await inspect(await pack({...manifest,version:'1.1.0'},'(()=>{throw Error("BROKEN")})()'));
  expect(await call('/plugins')).toEqual(before);
  await expect(call('/plugins/install','POST',{installId})).rejects.toThrow();
  expect(await call('/plugins')).toEqual(before);
  expect((await readdir(join(options.dataRoot,'plugins'))).some(n=>n.startsWith('.install-'))).toBe(false);
});

it('cancels the online check on close and frees unclaimed packages',async()=>{
  const {state,url}=releases();
  const advance=clockAtInstall();
  const {call,server,options}=await service();
  const preview=await call('/plugins/inspect','POST',{url});
  await call('/plugins/install','POST',{installId:preview.installId});
  const stale=await call('/plugins/inspect','POST',await pack());
  await server.close();
  expect((await readdir(join(options.dataRoot,'plugins'))).some(n=>n.startsWith('.install-'))).toBe(false);
  advance(day+1);
  let cancelled=false,started=false;
  state.delay=signal=>new Promise((_,reject)=>{
    started=true;
    signal.addEventListener('abort',()=>{cancelled=true;reject(signal.reason);},{once:true});
  });
  const next=await service(undefined,undefined,undefined,options);
  await expect.poll(()=>started).toBe(true);
  await expect(next.call('/plugins/install','POST',{installId:stale.installId})).rejects.toThrow('PLUGIN_CONFIRMATION_EXPIRED');
  await next.server.close();
  expect(cancelled).toBe(true);
});

it('discovers releases for damaged installations without downloading them, then rejects incompatible archives',async()=>{
  const {state,url,requests,downloads}=releases();
  const {call,options,server}=await service();
  const {installId}=await call('/plugins/inspect','POST',{url});
  await call('/plugins/install','POST',{installId});
  await server.close();
  const dir=join(options.dataRoot,'plugins',state.id,state.version);
  await writeFile(join(dir,'manifest.json'),'broken');
  state.specVersion='0.2';state.version='1.1.0';state.releaseId++;
  requests.length=downloads.length=0;
  const next=await service(undefined,undefined,undefined,options);
  const row=async()=>(await next.call('/plugins')).items.find((item:{id:string})=>item.id===state.id);
  expect(await next.call(check,'POST',{})).toMatchObject({checked:1,newer:1});
  expect(await row()).toMatchObject({source:'github',error:'PLUGIN_LOAD_FAILED',instanceId:null,newRelease:{version:state.version}});
  expect(requests).toHaveLength(1);
  expect(downloads).toHaveLength(0);
  await expect(next.call('/plugins/'+state.id+'/inspect','POST',{})).rejects.toThrow('PLUGIN_SPEC_UNSUPPORTED');
  expect(downloads).toHaveLength(1);
  expect((await row()).newRelease).toBeUndefined();
  state.specVersion='0.4';state.minHostVersion='99.0.0';
  await expect(next.call('/plugins/'+state.id+'/inspect','POST',{})).rejects.toThrow('HOST_VERSION_UNSUPPORTED');
  expect(await row()).toMatchObject({error:'PLUGIN_LOAD_FAILED',version:'1.0.0',instanceId:null});
});

it('restores the published files and keeps the private data when a staged directory disappears during reinstallation',async()=>{
  const {call,options,server}=await service();
  const zip=await pack();
  await installZip(call,zip);
  const before=await call('/plugins');
  const target='/plugins/'+manifest.id;
  const addr={scope:'settings',scopeId:'',key:'demo'};
  await call(target+'/data/set','POST',{...addr,value:42});
  const {installId}=await call(target+'/inspect','POST',zip);
  const dir=join(options.dataRoot,'plugins');
  const temp=(await readdir(dir)).find(n=>n.startsWith('.install-'))!;
  await rename(join(dir,temp,'contents'),join(dir,temp,'interrupted'));
  await expect(call('/plugins/install','POST',{installId})).rejects.toThrow('ENOENT');
  expect(await call('/plugins')).toEqual(before);
  expect(await call(target+'/data/get','POST',addr)).toMatchObject({value:42});
  await server.close();
  const next=await service(undefined,undefined,undefined,options);
  expect(await next.call(target+'/data/get','POST',addr)).toMatchObject({value:42});
});

it('coalesces manual checks with startup and preserves previews until the installation changes',async()=>{
  const {state,url,requests}=releases();
  const advance=clockAtInstall();
  const {call,server,options}=await service();
  const {installId}=await call('/plugins/inspect','POST',{url});
  await call('/plugins/install','POST',{installId});
  await server.close();
  advance(day+1);
  requests.length=0;
  let release!:()=>void;
  const gate=new Promise<void>(resolve=>release=resolve);
  state.delay=()=>gate;
  const next=await service(undefined,undefined,undefined,options);
  const path='/plugins/'+state.id;
  const row=async()=>(await next.call('/plugins')).items.find((item:{id:string})=>item.id===state.id);
  await expect.poll(()=>requests.length).toBe(1);
  state.delay=undefined;
  const manual=Promise.all([next.call(check,'POST',{}),next.call(check,'POST',{})]);
  const prepare=async()=>{
    const instance=(await row()).instanceId;
    expect(instance).toEqual(expect.any(String));
    const pending=await next.call(path+'/inspect','POST',{});
    expect(pending.operation).toBe('reinstall');
    expect(requests).toHaveLength(4);
    expect(requests.at(-1)).toBe(url+'/releases/download/v1.0.0/alice--demo-1.0.0.zip');
    return {pending,instance};
  };
  const {pending,instance}=await prepare().finally(release);
  expect(await manual).toEqual(Array(2).fill({total:1,checked:1,newer:0,failed:0,skipped:0}));
  expect((await row()).newRelease).toBeUndefined();
  expect((await row()).instanceId).toBe(instance);
  const accepted=await next.call('/plugins/install','POST',{installId:pending.installId});
  expect(accepted.item.instanceId).not.toBe(instance);
  expect((await row()).newRelease).toBeUndefined();
  expect(requests).toHaveLength(4);
  const stale=await next.call(path+'/inspect','POST',{});
  await next.call(path+'/enabled','PATCH',{enabled:false});
  await expect(next.call('/plugins/install','POST',{installId:stale.installId})).rejects.toThrow('PLUGIN_INSTALL_CONFLICT');
  expect((await row()).enabled).toBe(false);
});

it.each([
  ['sillyrealms/plugin-vn','sillyrealms/vn','GITHUB_PLUGIN_ID_MISMATCH',1],
  ['alice/vn','sillyrealms/vn','GITHUB_PLUGIN_ID_MISMATCH',1],
  ['alice/vn','Alice/VN','INVALID_REQUEST',1],
  ['alice/night.mode','alice/night.mode','GITHUB_PLUGIN_ID_MISMATCH',0],
] as const)('rejects %s claiming %s without publishing the archive',async(repo,id,code,count)=>{
  const {state,url,downloads}=releases(repo);
  state.id=id;
  const {call}=await service();
  const previous=await call('/plugins');
  await expect(call('/plugins/inspect','POST',{url})).rejects.toThrow(code);
  expect(downloads).toHaveLength(count);
  expect(await call('/plugins')).toEqual(previous);
});

it('uses the canonical API name and treats independent releases under the platform owner as GitHub plugins',async()=>{
  const {state,url}=releases('sillyrealms/vn');
  state.fullName='SillyRealms/VN';
  const {call,server,options}=await service();
  const preview=await call('/plugins/inspect','POST',{url});
  expect(preview).toMatchObject({source:'github',repository:state.fullName,manifest:{id:state.id}});
  await call('/plugins/install','POST',{installId:preview.installId});
  const path='/plugins/'+state.id;
  await call(path+'/enabled','PATCH',{enabled:false});
  await server.close();
  const app=await service(undefined,undefined,undefined,options);
  const row=async()=>(await app.call('/plugins')).items.find((item:{id:string})=>item.id===state.id);
  expect((await row()).newRelease).toBeUndefined();
  expect(await row()).toMatchObject({source:'github',enabled:false,github:{repository:state.fullName}});
  state.fullName=state.repo;
  const next=await app.call(path+'/inspect','POST',{});
  expect(next.operation).toBe('reinstall');
  const result=await app.call('/plugins/install','POST',{installId:next.installId});
  expect(result.item).toMatchObject({enabled:false,instanceId:null});
  state.repositoryId++;
  await expect(app.call(path+'/inspect','POST',{})).rejects.toThrow('PLUGIN_ORIGIN_CONFLICT');
  const replacement=await app.call('/plugins/inspect','POST',{url});
  expect(replacement.operation).toBe('replace');
  await app.call(path+'/uninstall','POST',{installationRevision:(await row()).installationRevision,deleteData:false});
  expect(await row()).toBeUndefined();
});

it.each([
  ['renamed',{fullName:'alice/renamed'},'PLUGIN_ORIGIN_CONFLICT'],
  ['transferred',{fullName:'bob/demo'},'PLUGIN_ORIGIN_CONFLICT'],
  ['recreated',{repositoryId:9876},'PLUGIN_ORIGIN_CONFLICT'],
  ['misidentified',{id:'bob/demo'},'GITHUB_PLUGIN_ID_MISMATCH'],
] as const)('rejects a %s repository or release during preflight even if a newer version is advertised',async(_,change,code)=>{
  const {state,url,requests,downloads}=releases();
  const {call}=await service();
  const {installId}=await call('/plugins/inspect','POST',{url});
  await call('/plugins/install','POST',{installId});
  requests.length=downloads.length=0;
  const id=state.id,path='/plugins/'+id;
  Object.assign(state,change,{version:'1.1.0'});
  const row=async()=>(await call('/plugins')).items.find((item:{id:string})=>item.id===id);
  await call(check,'POST',{});
  expect(requests).toEqual(['https://api.github.com/repos/'+id+'/releases/latest']);
  if('fullName' in change)expect((await row()).newRelease).toBeUndefined();
  else expect((await row()).newRelease.version).toBe(state.version);
  await expect(call(path+'/inspect','POST',{})).rejects.toThrow(code);
  expect(await row()).toMatchObject({source:'github',enabled:true,version:'1.0.0',error:null,github:{repository:id}});
  expect((await row()).newRelease).toBeUndefined();
  expect(downloads).toHaveLength('id' in change?1:0);
});
