import {createHash} from 'node:crypto';
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {expect,it,onTestFinished,vi} from 'vitest';
import {start} from './fixtures/server.js';
import {launch} from './fixtures/server.js';
import {archive,releases} from './fixtures/plugins/github.js';

async function fixture(){
  const options=await launch(),dir=join(options.assetRoot,'preinstall/plugins');
  await mkdir(dir,{recursive:true});
  const path=join(options.assetRoot,'index.json');
  const base=JSON.parse(await readFile(path,'utf8'));
  async function snapshot(name:string,version='1.0.0'){
    const id='alice/'+name,file=name+'.zip';
    const manifest={id,name,version,specVersion:'0.4',pinned:true,pages:{home:'components/Home.tsx'}};
    const bytes=await archive({'snapshot/manifest.json':JSON.stringify(manifest),'snapshot/components/Home.tsx':'export default ()=>null;'});
    await writeFile(join(dir,file),bytes);
    return {id,file,version,repository:'Alice/'+name,repositoryId:'1234',commit:'1'.repeat(40),
      sha256:createHash('sha256').update(bytes).digest('hex')};
  }
  type Snapshot=Awaited<ReturnType<typeof snapshot>>;
  async function boot(...preinstalledPlugins:(Snapshot|Omit<Snapshot,'commit'>&{releaseId:string;assetId:string})[]){
    await writeFile(path,JSON.stringify({...base,preinstalledPlugins}));
    const server=await start(options);
    onTestFinished(server.close);
    async function call(route='',body?:object,method='POST'){
      const zip=Buffer.isBuffer(body);
      const response=await server.fetch(new Request('http://localhost/api/v1/plugins'+route,body?
        {method,headers:{'content-type':zip?'application/zip':'application/json'},body:zip?new Uint8Array(body):JSON.stringify(body)}:{}));
      const result=JSON.parse(await response.text());
      expect(result.success,result.errorCode).toBe(true);
      return result.data;
    }
    const list=async()=>(await call()).items;
    return {...server,call,list};
  }
  return {boot,snapshot,dir};
}

it.each([false,true])('seeds GitHub once per ID, respects uninstall (clear=%s) and previews a fresh install',async deleteData=>{
  const {state,url,requests}=releases();
  const {boot,snapshot}=await fixture();
  const item=await snapshot('demo'),id=item.id;
  const first=await boot(item);
  expect(await first.list()).toMatchObject([{id,source:'github',enabled:true,error:null,github:{repository:item.repository,commit:item.commit}}]);
  expect(await first.call('/navigation')).toMatchObject({items:[{id,page:'home'}],pinnedPlugins:[id]});
  await first.call('/'+id+'/data/set',{scope:'settings',scopeId:'',key:'text',value:'saved'});
  await first.call('/'+id+'/enabled',{enabled:false},'PATCH');
  await first.close();
  const newer=await snapshot('demo','2.0.0'),second=await boot(newer);
  const saved=await second.list();
  expect(saved).toMatchObject([{id,version:'1.0.0',enabled:false,source:'github'}]);
  await second.call('/'+id+'/uninstall',{installationRevision:saved[0].installationRevision,deleteData});
  await second.close();
  const extra=await snapshot('extra'),third=await boot(newer,extra);
  expect(await third.list()).toEqual([]);
  expect(requests).toEqual([]);
  state.version='0.9.0';
  const preview=await third.call('/inspect',{url});
  expect(preview).toMatchObject({operation:'install',previous:null,versionChange:0,retainedData:!deleteData});
  expect(JSON.stringify(preview)).not.toContain('1.0.0');
  await third.call('/install',{installId:preview.installId});
  expect(await third.list()).toMatchObject([{id,version:'0.9.0',enabled:true,source:'github'}]);
  await third.close();
  const fourth=await boot(newer);
  expect(await fourth.list()).toMatchObject([{id,version:'0.9.0',enabled:true}]);
});

it('keeps a plugin, its disabled state and settings when it leaves the preinstall list',async()=>{
  const {boot,snapshot}=await fixture();
  const item=await snapshot('optional'),path='/'+item.id;
  const first=await boot(item);
  const key={scope:'settings',scopeId:'',key:'text'};
  await first.call(path+'/data/set',{...key,value:'saved'});
  await first.call(path+'/enabled',{enabled:false},'PATCH');
  await first.close();
  const next=await boot();
  expect(await next.list()).toMatchObject([{id:item.id,version:item.version,source:'github',enabled:false}]);
  await next.call(path+'/enabled',{enabled:true},'PATCH');
  expect(await next.call(path+'/data/get',key)).toMatchObject({value:'saved'});
});

it('isolates invalid snapshots, retries on repair and never replaces a user ZIP',async()=>{
  const {boot,snapshot,dir}=await fixture();
  const a=await snapshot('alpha'),b=await snapshot('beta'),c=await snapshot('custom');
  const log=vi.spyOn(console,'error').mockImplementation(()=>{});
  onTestFinished(()=>{log.mockRestore();});
  const first=await boot({...a,sha256:'0'.repeat(64)},{...c,version:'1.0.1'},b);
  expect(log).toHaveBeenCalledWith({code:'PLUGIN_PREINSTALL_FAILED',id:a.id,reason:'PLUGIN_DIGEST_MISMATCH'});
  expect(log).toHaveBeenCalledWith({code:'PLUGIN_PREINSTALL_FAILED',id:c.id,reason:'PLUGIN_RELEASE_CONFLICT'});
  expect(await first.list()).toMatchObject([{id:b.id}]);
  const {installId}=await first.call('/inspect',await readFile(join(dir,c.file)));
  await first.call('/install',{installId});
  await first.close();
  const next=await boot(a,b,c);
  expect(await next.list()).toMatchObject([{id:a.id,source:'github'},{id:b.id,source:'github'},{id:c.id,source:'local'}]);
  await next.close();
  await expect(boot(a,a)).rejects.toThrow('PLUGIN_ID_CONFLICT');
});

it('checks a commit preinstall only after readiness and upgrades to an independently verified Release asset',async()=>{
  const {state,requests,downloads}=releases();
  const {boot,snapshot}=await fixture();
  const item=await snapshot('demo');
  const server=await boot(item);
  state.version='1.2.0';
  expect(requests).toEqual([]);
  server.ready();
  await expect.poll(async()=>(await server.list())[0].newRelease?.version).toBe(state.version);
  expect(await server.list()).toMatchObject([{version:item.version,github:{commit:item.commit},newRelease:{version:state.version}}]);
  expect(requests).toEqual(['https://api.github.com/repos/'+item.repository+'/releases/latest']);
  expect(downloads).toEqual([]);
  const preview=await server.call('/'+item.id+'/inspect',{});
  const source={repository:state.repo,releaseId:String(state.releaseId),assetId:String(state.assetId),sha256:state.sha256};
  expect(preview).toMatchObject({operation:'upgrade',previous:{version:item.version,commit:item.commit},...source});
  expect(downloads).toHaveLength(1);
  await server.call('/install',{installId:preview.installId});
  await server.close();
  requests.length=0;
  const restarted=await boot(item);
  restarted.ready();
  const [entry]=await restarted.list();
  expect(entry).toMatchObject({version:state.version,enabled:true});
  expect(entry.github).toEqual(source);
  expect(entry).not.toHaveProperty('newRelease');
  expect(requests).toEqual([]);
});

it('seeds a Release asset offline without requiring a fabricated commit or checking it before readiness',async()=>{
  const {requests}=releases();
  const {boot,snapshot,dir}=await fixture();
  const {id,version,file,repository,repositoryId}=await snapshot('demo');
  const manifest={id,name:'Demo',version,specVersion:'0.4',pages:{home:'components/Home.tsx'}};
  const zip=await archive({'manifest.json':JSON.stringify(manifest),'components/Home.tsx':'export default ()=>null;'});
  await writeFile(join(dir,file),zip);
  const github={repository,releaseId:'3200',assetId:'5200',sha256:createHash('sha256').update(zip).digest('hex')};
  const item={id,version,file,repositoryId,...github};
  const first=await boot(item);
  expect(await first.list()).toMatchObject([{id,enabled:true,github}]);
  await first.close();
  const reopened=await boot(item);
  expect(await reopened.list()).toMatchObject([{id,enabled:true,github}]);
  expect(requests).toEqual([]);
});

it('rechecks only expired plugins and merges manual refresh with the running check after a partial failure',async()=>{
  const {boot,snapshot}=await fixture();
  const a=await snapshot('alpha'),b=await snapshot('beta');
  const start=Date.now(),day=86_400_000;
  const clock=vi.spyOn(Date,'now').mockReturnValue(start);
  const endpoint=(repo:string)=>'https://api.github.com/repos/'+repo+'/releases/latest';
  const requests:string[]=[];
  let blocked=false,hold:Promise<void>|undefined;
  const github=vi.spyOn(globalThis,'fetch').mockImplementation(async input=>{
    const url=String(input);
    requests.push(url);
    if(url===endpoint(a.repository)){
      if(blocked)return new Response(null,{status:403});
      if(hold)await hold;
    }
    return Response.json({id:123,url:url.replace(/latest$/,'123'),draft:false,prerelease:false,tag_name:'v1.1.0'});
  });
  onTestFinished(()=>{clock.mockRestore();github.mockRestore();});
  const first=await boot(a,b);
  expect(await first.call('/updates/check',{})).toEqual({total:2,checked:2,newer:2,failed:0,skipped:0});
  clock.mockReturnValue(start+day-1);
  blocked=true;
  expect(await first.call('/updates/check',{})).toEqual({total:2,checked:1,newer:1,failed:1,skipped:0});
  expect(await first.list()).toMatchObject([
    {id:a.id,newRelease:{checkedAt:start}},
    {id:b.id,newRelease:{checkedAt:start+day-1}},
  ]);
  await first.close();

  clock.mockReturnValue(start+day+1);
  blocked=false;
  requests.length=0;
  let release!:()=>void;
  hold=new Promise<void>(resolve=>release=resolve);
  const next=await boot(a,b);
  next.ready();
  expect(requests).toEqual([endpoint(a.repository)]);
  const manual=next.call('/updates/check',{});
  // Let the in-process POST join the active batch before the first repository responds.
  setImmediate(release);
  expect(await manual).toEqual({total:2,checked:2,newer:2,failed:0,skipped:0});
  expect(requests).toEqual([endpoint(a.repository),endpoint(b.repository)]);
  expect(await next.list()).toMatchObject([
    {id:a.id,newRelease:{checkedAt:start+day+1}},
    {id:b.id,newRelease:{checkedAt:start+day+1}},
  ]);
});
