import {createHash,generateKeyPairSync,sign,randomUUID} from 'node:crypto';
import {dirname,join} from 'node:path';
import {readFile,readdir,writeFile} from 'node:fs/promises';
import {expect,it,vi,onTestFinished} from 'vitest';
import {start,service} from './fixtures/server.js';
import {modelServer} from './fixtures/model-server.js';
import {installZip,pack} from './fixtures/plugins/index.js';
import {launch} from './fixtures/server.js';

const hash=(text:string)=>createHash('sha256').update(text).digest('hex');
type Desktop='mac-x64'|'mac-arm64'|'win-x64';
const tag=(name:string)=>({tag_name:name,id:11,body:'## 修复\n- 窄屏',draft:false,prerelease:false,published_at:'2026-12-26',assets:[]});
const {privateKey,publicKey}=generateKeyPairSync('ec',{namedCurve:'prime256v1'});
const build={version:'0.1.0',platform:'android-arm64' as const,versionCode:4,publicKey:publicKey.export({type:'spki',format:'der'}).toString('base64')};
function fixture(platform:Desktop|'android-arm64'=build.platform,version='0.1.1',manual=false){
  const android=platform===build.platform;
  const label='v'+version;
  const prerelease=version.includes('-beta');
  const rootUrl='https://github.com/SillyRealms/SillyRealms/releases/download/'+label+'/';
  const file='SillyRealms-'+version+'-'+platform+(android?'.apk':platform==='win-x64'?'.exe':prerelease||manual?'.dmg':'.zip');
  const payload='signed fixture bytes';
  const row={...tag(label),prerelease,assets:[file,'sr-update.json','sr-update.sig'].map((name,i)=>({
    name,id:i+1,browser_download_url:rootUrl+name,size:payload.length}))};
  const manifest=JSON.stringify({schema:2,repository:'SillyRealms/SillyRealms',releaseId:11,
    commit:'a'.repeat(40),tag:row.tag_name,version,notesHash:hash(row.body),
    minVersion:'0.1.0',minSchema:10,maxSchema:12,targets:[{appId:android?'com.sillyrealms.next':'com.sillyrealms.next.desktop',platform,name:file,id:1,size:payload.length,
      sha256:hash(payload),...android&&{versionCode:5}}]});
  const files:Record<string,string>={[file]:payload,'sr-update.json':manifest,
    'sr-update.sig':sign('sha256',Buffer.from(manifest),privateKey).toString('base64')};
  let delay=false;
  const transport=vi.fn(async(url:string,options:{signal:AbortSignal})=>{
    if(url.includes('?per_page='))return Response.json([tag('android-v9.0.0'),{...tag('v9.0.0'),prerelease:true},{...tag('v8.0.0'),draft:true},row]);
    if(url.endsWith('/11'))return Response.json(row);
    if(url===rootUrl+file&&delay)await new Promise((_,reject)=>options.signal.addEventListener('abort',()=>reject(Error('cancelled'))));
    const body=files[url.slice(rootUrl.length)];
    if(!url.startsWith(rootUrl)||!body)throw Error('Unexpected URL');
    return new Response(body);
  });
  vi.stubGlobal('fetch',transport);
  onTestFinished(()=>{vi.unstubAllGlobals();});
  return {transport,files,file,payload,delay:()=>{delay=true;},row};
}
async function app(platform:Desktop|'web'|'android-arm64'=build.platform,version=build.version,manual=false){
  const install=vi.fn<()=>Promise<void>>().mockRejectedValue(Error('system rejected'));
  const options=await launch({update:{build:{...build,platform,version,manual},install}});
  const running=await start(options);
  onTestFinished(running.close);
  const request=async(action='',body?:object,extra?:Record<string,string>)=>{
    const url=options.webOrigin+'/api/v1/app-update'+action;
    const response=await running.fetch(new Request(url,{method:body?'POST':'GET',headers:{origin:options.webOrigin,
      'content-type':'application/json',...extra},...body&&{body:JSON.stringify(body)}}));
    const result=JSON.parse(await response.text());
    return result.success?result.data:result.errorCode;
  };
  running.ready();
  return {request,install,root:dirname(options.dataRoot),data:options.dataRoot};
}
it('rehearses 0.1.0 to 0.1.1 through the management API, verified download, snapshot and rejected OS handoff',async()=>{
  const {transport,payload}=fixture();
  const {request,install,root,data}=await app();
  const initial=await request('?wait=1');
  expect(initial).toMatchObject({version:'0.1.0',phase:'available',candidate:{version:'0.1.1'}});
  await request();
  expect(transport.mock.calls.filter(([url])=>url.includes('?per_page='))).toHaveLength(1);
  expect(await request('/upgrade',{candidate:'old',requestId:randomUUID()})).toBe('UPDATE_CONFLICT');
  expect(await request('/check',{}, {'x-sr-binding':'stage'})).toBe('INVALID_BINDING');
  expect(await request('/check',{}, {origin:'https://other.test'})).toBe('ORIGIN_DENIED');
  await writeFile(join(data,'player.txt'),'original');
  const body={candidate:initial.candidate.id,requestId:randomUUID()};
  const {task}=await request('/upgrade',body);
  expect(task).toBeTruthy();
  expect((await request('/upgrade',body)).task).toBe(task);
  await vi.waitFor(async()=>expect((await request()).error).toBe('install'));
  expect(install).toHaveBeenCalledOnce();
  const parent=join(root,'upgrade-backups');
  const backup=join(parent,(await readdir(parent))[0]!);
  expect(await readFile(join(backup,'player.txt'),'utf8')).toBe('original');
  expect((await readFile(join(backup,'application.sqlite'))).length).toBeGreaterThan(payload.length);
  expect(await readdir(backup)).not.toContain('.sr-v3.pid');
  expect(await readdir(join(backup,'.runtime'))).not.toContain('updates');
  expect(await readdir(root)).not.toContain('sr-update.apk');
  expect((await request('/check',{})).phase).toBe('available');
});
it.each(['mac-x64','mac-arm64','win-x64'] as const)('selects the signed %s artifact before handing it to the desktop host',async platform=>{
  const {file,transport,files}=fixture(platform);
  const {request,install}=await app(platform);
  const {candidate}=await request('?wait=1');
  expect(candidate.version).toBe('0.1.1');
  await request('/upgrade',{candidate:candidate.id,requestId:randomUUID()});
  await vi.waitFor(()=>expect(install).toHaveBeenCalledOnce());
  expect(transport.mock.calls.filter(([url])=>url.endsWith('/'+file))).toHaveLength(1);
  expect(install).toHaveBeenCalledWith(expect.objectContaining({manifest:files['sr-update.json'],signature:files['sr-update.sig']}));
});
it('cancels only the matching download and does not start installation',async()=>{
  const {delay,transport,file}=fixture();
  const {request,install,root}=await app();
  const {candidate}=await request('?wait=1');
  delay();
  const {task}=await request('/upgrade',{candidate:candidate.id,requestId:randomUUID()});
  await vi.waitFor(()=>expect(transport.mock.calls.some(([url])=>url.endsWith(file))).toBe(true));
  expect(await request('/cancel',{task:randomUUID()})).toBe('UPDATE_CONFLICT');
  expect((await request('/cancel',{task})).phase).toBe('available');
  expect(install).not.toHaveBeenCalled();
  expect(await readdir(root)).not.toContain('sr-update.apk');
});
it.each(['signature','asset','withdrawn'])('rejects a changed %s before handing bytes to the OS',async mode=>{
  const {files,file,row}=fixture();
  const {request,install}=await app();
  const {candidate}=await request('?wait=1');
  if(mode==='withdrawn')row.draft=true;
  else files[mode==='signature'?'sr-update.sig':file]='bad';
  await request('/upgrade',{candidate:candidate.id,requestId:randomUUID()});
  await vi.waitFor(async()=>expect((await request()).phase).toBe('failed'));
  expect((await request()).candidate).toBeUndefined();
  expect(install).not.toHaveBeenCalled();
});
it('keeps source-only Web offline and never exposes installation',async()=>{
  const {transport}=fixture();
  const {request}=await app('web');
  expect(await request('?wait=1')).toMatchObject({phase:'idle',installable:false});
  await request('/check',{});
  expect(transport).not.toHaveBeenCalled();
  expect(await request('/upgrade',{})).toBe('NOT_FOUND');
  expect(await request('/cancel',{})).toBe('NOT_FOUND');
});

it('coalesces the startup and manual check and respects a GitHub rate limit without a timer',async()=>{
  let respond!:(response:Response)=>void;
  const pending=new Promise<Response>(resolve=>{respond=resolve;});
  const transport=vi.fn((url:string)=>url.includes('/releases?per_page=')?pending:Promise.resolve(new Response(null,{status:503})));
  vi.stubGlobal('fetch',transport);
  onTestFinished(()=>{vi.unstubAllGlobals();});
  const {request}=await app();
  expect((await request()).phase).toBe('checking');
  const manual=request('/check',{});
  respond(new Response(null,{status:429,headers:{'retry-after':'30'}}));
  expect((await manual).error).toBe('rate');
  expect((await request('/check',{})).error).toBe('rate');
  expect(transport.mock.calls.filter(([url])=>url.includes('/releases?per_page='))).toHaveLength(1);
});

it('keeps the same candidate and releases the write gate after a backup failure',async()=>{
  fixture();
  const {request,root,install}=await app();
  await writeFile(join(root,'upgrade-backups'),'occupied');
  const {candidate}=await request('?wait=1');
  await request('/upgrade',{candidate:candidate.id,requestId:randomUUID()});
  await vi.waitFor(async()=>expect(await request()).toMatchObject({phase:'failed',error:'backup',candidate}));
  expect(install).not.toHaveBeenCalled();
  expect(await readdir(root)).not.toContain('sr-update.apk');
});

it('blocks updates on a lower Android build code and prevents automatic downgrade',async()=>{
  const {transport}=fixture();
  const options=await launch({update:{build:{...build,versionCode:6},install:async()=>{throw Error('unexpected');}}});
  const running=await start(options);
  onTestFinished(running.close);
  running.ready();
  running.ready();
  const res=await running.fetch(new Request(options.webOrigin+'/api/v1/app-update?wait=1'));
  expect(JSON.parse(await res.text()).data).toMatchObject({phase:'failed',error:'invalid'});
  expect(transport.mock.calls.filter(([url])=>url.includes('?per_page='))).toHaveLength(1);
});

it.each(['0.1.1-beta','0.1.1-beta.1'])('offers a stable release to %s including unnumbered betas',async version=>{
  fixture();
  const {request}=await app('android-arm64',version);
  expect(await request('/check',{})).toMatchObject({phase:'available',candidate:{version:'0.1.1'}});
});

it.each(['0.1.2-beta','0.1.2'])('offers a higher beta to Android %s in one channel',async version=>{
  fixture('android-arm64','0.1.3-beta');
  const {request}=await app('android-arm64',version);
  expect(await request('?wait=1')).toMatchObject({candidate:{version:'0.1.3-beta',manual:false}});
});

it.each(['mac-arm64','mac-x64','win-x64'] as const)('requires explicit open of a verified beta on %s',async platform=>{
  const {transport,file}=fixture(platform,'0.1.3-beta');
  const {request,install}=await app(platform,'0.1.2-beta',true);
  install.mockResolvedValue(undefined);
  const {candidate}=await request('?wait=1');
  expect(candidate.manual).toBe(true);
  const action=(open:boolean)=>request('/upgrade',{candidate:candidate.id,requestId:randomUUID(),open});
  expect(await action(true)).toBe('UPDATE_CONFLICT');
  await action(false);
  await vi.waitFor(async()=>expect((await request()).phase).toBe('downloaded'));
  expect(install).not.toHaveBeenCalled();
  expect(await action(false)).toBe('UPDATE_CONFLICT');
  await action(true);
  await vi.waitFor(async()=>expect((await request()).phase).toBe('available'));
  expect(install).toHaveBeenCalledOnce();
  expect(transport.mock.calls.filter(([url])=>url.endsWith('/'+file))).toHaveLength(1);
});

it('does not offer a beta over a stable version of the same number',async()=>{
  fixture('android-arm64','0.1.2-beta');
  const {request}=await app('android-arm64','0.1.2');
  expect(await request('?wait=1')).toMatchObject({phase:'current'});
});

it('rechecks a downloaded DMG before opening it even when moving to stable',async()=>{
  const {row}=fixture('mac-arm64','0.1.2',true);
  const {request,install}=await app('mac-arm64','0.1.2-beta',true);
  const {candidate}=await request('?wait=1');
  await request('/upgrade',{candidate:candidate.id,requestId:randomUUID()});
  await vi.waitFor(async()=>expect((await request()).phase).toBe('downloaded'));
  row.draft=true;
  await request('/upgrade',{candidate:candidate.id,requestId:randomUUID(),open:true});
  await vi.waitFor(async()=>expect((await request()).error).toBe('changed'));
  expect(install).not.toHaveBeenCalled();
});

it('checks pending deletion hooks at both upgrade gates and rejects tail writes during handoff',async()=>{
  const model=await modelServer('ok','ok');
  let finish!:()=>void,release!:()=>void;
  const installing=new Promise<void>(resolve=>{finish=resolve;});
  const downloading=new Promise<void>(resolve=>{release=resolve;});
  const install=vi.fn(()=>installing);
  const original=fetch;
  const {transport,file}=fixture();
  let started=false;
  vi.stubGlobal('fetch',async(url:string,init:RequestInit)=>{
    if(!String(url).startsWith('https://github.com/')&&!String(url).startsWith('https://api.github.com/'))return original(url,init);
    if(String(url).endsWith(file)){started=true;await downloading;}
    return transport(url,{signal:init.signal!});
  });
  const {options,setup,call,running}=await service(model.url,undefined,undefined,{update:{build,install}});
  const {runs}=await setup();
  const id='demo/gate';
  await installZip(call,await pack({id,name:id,specVersion:'0.4',version:'1.0.0',
    runtime:{entry:'quickjs',path:'runtime/main.js',hooks:['runDeleted']}},
    `({hooks:{async 'runDeleted'(input,ctx){
      const key={scope:'gate',scopeId:'',key:input.deletedRunId}
      let row=await ctx.pluginData.set({...key,value:'busy'})
      while(row.value==='busy')row=await ctx.pluginData.get(key)
      await ctx.pluginData.set({...key,value:'done',ifMatch:{id:row.id,version:row.version}})
    }}})`));
  const first=await call(runs,'POST',{agentId:'narrative',input:'first'});
  const last=await call(runs,'POST',{agentId:'narrative',input:'last'});
  running.ready();
  const {candidate}=await call('/app-update?wait=1');
  const upgrade=()=>call('/app-update/upgrade','POST',{candidate:candidate.id,requestId:randomUUID()});
  const key={scope:'gate',scopeId:'',key:last.runId},data='/plugins/'+id+'/data/';
  try{
    await upgrade();
    await expect.poll(()=>started).toBe(true);
    await call(runs+'/tail?runId='+last.runId,'DELETE');
    await expect.poll(()=>call(data+'get','POST',key)).toMatchObject({value:'busy'});
    release();
    await expect.poll(()=>call('/app-update')).toMatchObject({phase:'failed',error:'busy'});
    expect(await upgrade()).toMatchObject({phase:'failed',error:'busy'});
    expect(install).not.toHaveBeenCalled();
    expect(await readdir(dirname(options.dataRoot))).not.toContain('upgrade-backups');
    const {id,version}=await call(data+'get','POST',key);
    await call(data+'set','POST',{...key,value:'released',ifMatch:{id,version}});
    await expect.poll(()=>call(data+'get','POST',key)).toMatchObject({value:'done'});
    await expect.poll(async()=> (await upgrade()).phase).toBe('downloading');
    // Check in-process so the short backup phase cannot finish between two network round trips.
    const local=(path:string,method='GET')=>running.fetch(new Request(options.webOrigin+'/api/v1'+path,
      {method,headers:{origin:options.webOrigin}}));
    const phase=async()=>JSON.parse(await (await local('/app-update')).text()).data.phase;
    while(await phase()==='downloading')await new Promise<void>(resolve=>setImmediate(resolve));
    for(const expected of ['preparing','installing']){
      if(expected==='installing')await expect.poll(()=>install.mock.calls.length).toBe(1);
      expect(await phase()).toBe(expected);
      const blocked=await local(runs+'/tail?runId='+first.runId,'DELETE');
      expect(blocked.status).toBe(409);
      expect(await blocked.json()).toMatchObject({errorCode:'UPDATE_BUSY'});
    }
    expect((await call(runs)).items[0].id).toBe(first.runId);
  }finally{finish();release();}
},20000);

it('restores a candidate with the interrupted-install warning but revalidates before download',async()=>{
  const {transport,row}=fixture();
  const install=vi.fn();
  const options=await launch({update:{build,install}});
  async function boot(){
    const running=await start(options);
    onTestFinished(running.close);
    running.ready();
    async function view(){
      const response=await running.fetch(new Request(options.webOrigin+'/api/v1/app-update?wait=1'));
      return JSON.parse(await response.text()).data;
    }
    return {running,view};
  }
  const first=await boot();
  const before=await first.view();
  await first.running.close();
  await writeFile(join(dirname(options.dataRoot),'sr-update-pending.json'),JSON.stringify({platform:build.platform,version:'0.1.1'}));
  transport.mockClear();
  const next=await boot();
  expect(await next.view()).toEqual({...before,error:'install'});
  expect(transport).not.toHaveBeenCalled();
  row.draft=true;
  await next.running.fetch(new Request(options.webOrigin+'/api/v1/app-update/upgrade',{method:'POST',
    headers:{origin:options.webOrigin,'content-type':'application/json'},
    body:JSON.stringify({candidate:before.candidate.id,requestId:randomUUID()})}));
  await expect.poll(async()=>(await next.view()).error).toBe('changed');
  expect(install).not.toHaveBeenCalled();
  expect((await next.view()).candidate).toBeUndefined();
  await next.running.close();
  transport.mockClear();
  const last=await boot();
  expect((await last.view()).candidate).toBeUndefined();
  expect(transport).toHaveBeenCalledTimes(1);
});

it('does not cache an incomplete list, respects build changes and distinguishes non-rate 403s',async()=>{
  const {transport}=fixture();
  const options=await launch({update:{build:{...build},install:async()=>{}}});
  async function check(){
    const running=await start(options);
    try{
      running.ready();
      const response=await running.fetch(new Request(options.webOrigin+'/api/v1/app-update?wait=1'));
      return JSON.parse(await response.text()).data;
    }finally{await running.close();}
  }
  transport.mockResolvedValueOnce(Response.json([],{headers:{link:'<next>; rel="next"'}}))
    .mockResolvedValueOnce(new Response('Forbidden',{status:403}));
  expect(await check()).toMatchObject({phase:'failed',error:'denied'});
  expect(transport).toHaveBeenCalledTimes(2);
  expect(await check()).toMatchObject({phase:'available'});
  transport.mockClear();
  expect(await check()).toMatchObject({phase:'available'});
  expect(transport).not.toHaveBeenCalled();
  options.update!.build.version='0.1.1';
  expect(await check()).toMatchObject({phase:'current'});
  expect(transport).toHaveBeenCalledTimes(1);
});

it('does not let an edited cache bypass a manual installer confirmation',async()=>{
  const {transport}=fixture('mac-arm64','0.1.3-beta',true);
  const install=vi.fn();
  const options=await launch({update:{build:{...build,platform:'mac-arm64',manual:true},install}});
  async function boot(){
    const running=await start(options);
    try{
      running.ready();
      const res=await running.fetch(new Request(options.webOrigin+'/api/v1/app-update?wait=1'));
      return JSON.parse(await res.text()).data;
    }finally{await running.close();}
  }
  expect((await boot()).candidate.manual).toBe(true);
  const path=join(options.dataRoot,'.runtime','updates','app.json');
  const row=JSON.parse(await readFile(path,'utf8'));
  row.candidate.manual=false;
  await writeFile(path,JSON.stringify(row));
  transport.mockClear();
  expect((await boot()).candidate.manual).toBe(true);
  expect(transport.mock.calls.some(([url])=>url.includes('?per_page='))).toBe(true);
  expect(install).not.toHaveBeenCalled();
});
