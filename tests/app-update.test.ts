import {createHash,generateKeyPairSync,sign,randomUUID} from 'node:crypto';
import {dirname,join} from 'node:path';
import {readFile,readdir,writeFile} from 'node:fs/promises';
import {expect,it,vi,onTestFinished} from 'vitest';
import {start} from './fixtures/server.js';
import {launch} from './fixtures/server.js';

const hash=(text:string)=>createHash('sha256').update(text).digest('hex');
type Desktop='mac-x64'|'mac-arm64'|'win-x64';
const tag=(name:string)=>({tag_name:name,id:11,body:'## 修复\n- 窄屏',draft:false,prerelease:false,published_at:'2026-12-26',assets:[]});
const {privateKey,publicKey}=generateKeyPairSync('ec',{namedCurve:'prime256v1'});
const build={version:'0.1.0',platform:'android-arm64' as const,versionCode:4,publicKey:publicKey.export({type:'spki',format:'der'}).toString('base64')};
function fixture(platform:Desktop|'android-arm64'=build.platform){
  const android=platform===build.platform;
  const label=android?'android-v0.1.1':'v0.1.1';
  const rootUrl='https://github.com/SillyRealms/SillyRealms/releases/download/'+label+'/';
  const file='SillyRealms-0.1.1-'+platform+(android?'.apk':platform==='win-x64'?'.exe':'.zip');
  const payload='signed fixture bytes';
  const row={...tag(label),assets:[file,'sr-update.json','sr-update.sig'].map((name,i)=>({
    name,id:i+1,browser_download_url:rootUrl+name,size:payload.length}))};
  const manifest=JSON.stringify({schema:1,repository:'SillyRealms/SillyRealms',channel:'stable',releaseId:11,
    appId:android?'com.sillyrealms.next':'com.sillyrealms.next.desktop',commit:'a'.repeat(40),tag:row.tag_name,version:'0.1.1',notesHash:hash(row.body),
    minVersion:'0.1.0',minSchema:8,maxSchema:8,targets:[{platform,name:file,id:1,size:payload.length,
      sha256:hash(payload),...android&&{versionCode:5}}]});
  const files:Record<string,string>={[file]:payload,'sr-update.json':manifest,
    'sr-update.sig':sign('sha256',Buffer.from(manifest),privateKey).toString('base64')};
  let delay=false;
  const transport=vi.fn(async(url:string,options:{signal:AbortSignal})=>{
    if(url.includes('?per_page='))return Response.json([tag(android?'v9.0.0':'android-v9.0.0'),{...tag('android-v1.0.0'),prerelease:true},row]);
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
async function app(platform:Desktop|'web'|'android-arm64'=build.platform,version=build.version){
  const install=vi.fn<()=>Promise<never>>().mockRejectedValue(Error('system rejected'));
  const options=await launch({update:{build:{...build,platform,version},install}});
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
  expect(await request('/check',{}, {'x-sr-binding':'stage'})).toBe('SESSION_FORBIDDEN');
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
it('selects Web by numeric version across pages and never exposes installation',async()=>{
  const transport=vi.fn(async(url:string)=>url.endsWith('page=1')?
    Response.json([tag('web-v0.9.0'),tag('android-v7.0.0')],{headers:{link:'<next>; rel="next"'}}):
    Response.json([tag('web-v0.10.0'),{...tag('web-v2.1.0'),draft:true}]));
  vi.stubGlobal('fetch',transport);
  onTestFinished(()=>{vi.unstubAllGlobals();});
  const {request}=await app('web');
  expect(await request('?wait=1')).toMatchObject({candidate:{version:'0.10.0'},installable:false});
  expect(await request('/upgrade',{})).toBe('NOT_FOUND');
  expect(await request('/cancel',{})).toBe('NOT_FOUND');
});

it('coalesces the startup and manual check and respects a GitHub rate limit without a timer',async()=>{
  let respond!:(response:Response)=>void;
  const pending=new Promise<Response>(resolve=>{respond=resolve;});
  const transport=vi.fn((url:string)=>url.includes('/releases?per_page=')?pending:Promise.resolve(new Response(null,{status:503})));
  vi.stubGlobal('fetch',transport);
  onTestFinished(()=>{vi.unstubAllGlobals();});
  const {request}=await app('web');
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

it('offers the stable release of the same version to an installed beta and ignores prereleases',async()=>{
  fixture();
  const {request}=await app('android-arm64','0.1.1-beta.1');
  expect(await request('/check',{})).toMatchObject({phase:'available',candidate:{version:'0.1.1'}});
});
