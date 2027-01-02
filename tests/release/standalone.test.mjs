import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdir,mkdtemp,rm,readdir,writeFile,readFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {spawn} from 'node:child_process';
import {createServer} from 'node:net';
import {once} from 'node:events';
import {createInterface} from 'node:readline';

const webPort=Number(process.env.SR_WEB_PORT??45862),stagePort=Number(process.env.SR_STAGE_PORT??45863);
const host='http://127.0.0.1:'+webPort,frame='http://127.0.0.1:'+stagePort;
test('Web starts after a port failure, streams events, and returns to the same save after a forced exit',{timeout:30000},async t=>{
  const dir=await mkdtemp(join(tmpdir(),'sr-standalone-'));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  const root=join(dir,'web');
  const sentinel=join(dir,'other.sqlite');
  await writeFile(sentinel,'other');
  const boot=(dataRoot=root)=>{
    const child=spawn(process.execPath,[resolve('apps/server/dist/main/web.js')],{cwd:dir,
      env:{...process.env,SR_DATA_ROOT:dataRoot},stdio:['ignore','pipe','pipe']});
    const exit=once(child,'exit');
    const ready=once(createInterface({input:child.stdout}),'line');
    let reason='';child.stderr.on('data',buf=>reason+=buf);
    t.after(()=>{if(child.exitCode===null&&child.signalCode===null)child.kill();});
    return {child,exit,ready:()=>Promise.race([ready,exit]).then(([line])=>assert.equal(line,host,reason)),reason:()=>reason};
  };
  const v1=Buffer.alloc(100);
  v1.writeUInt32BE(1,60);v1.writeUInt32BE(0x53525633,68);
  const legacy=join(dir,'v1');
  await mkdir(legacy);
  await writeFile(join(legacy,'application.sqlite'),v1);
  const denied=boot(legacy);
  assert.notEqual((await denied.exit)[0],0);
  assert.match(denied.reason(),/DATABASE_IDENTITY.*本版需要空数据目录.*保留原目录/);
  assert.deepEqual(await readFile(join(legacy,'application.sqlite')),v1);
  const conflict=createServer().listen(webPort,'127.0.0.1');
  await once(conflict,'listening');
  try{
    const failure=boot();
    assert.notEqual((await failure.exit)[0],0);
    assert.match(failure.reason(),/EADDRINUSE/);
    assert.ok(!(await readdir(root)).includes('.sr-v3.pid'));
    await assert.rejects(fetch(frame));
  }finally{conflict.close();}
  const first=boot();
  await first.ready();
  async function api(path,body){
    const r=await fetch(host+'/api/v1'+path,body?{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body)}:{});
    assert.equal(r.ok,true,path);
    return (await r.json()).data;
  }
  assert.equal((await fetch(host)).status,200);
  for(const [side,origin] of [['host',host],['frame',frame]]){
    const assets=join('apps/web/dist',side,'assets');
    const files=(await readdir(assets)).filter(file=>/\.(js|css)$/.test(file));
    assert.ok(files.some(file=>file.endsWith('.js')),side);
    for(const file of files){
      const response=await fetch(origin+'/assets/'+file);
      assert.equal(response.status,200,file);
      const js=file.endsWith('.js');
      assert.equal(response.headers.get('content-type'),js?'text/javascript':'text/css',file);
      const bytes=Buffer.from(await response.arrayBuffer());
      if(js)assert.ok(bytes.length<=500_000,file+' exceeds 500 kB');
      assert.ok(bytes.equals(await readFile(join(assets,file))),file);
    }
  }
  const license=await fetch(host+'/assets/licenses.txt');
  assert.equal(license.status,200);
  const text=await license.text();
  for(const marker of ['SillyRealms Community License','SRCL-1.0','express written permission','以英文正式版 LICENSE 为准','明确书面授权','Apache License','THIRD-PARTY-NOTICES.md','react@']){
    assert.ok(text.includes(marker),marker);
  }
  assert.equal((await fetch(frame+'/frame.html')).status,200);
  assert.equal((await fetch(frame+'/api/v1/worlds')).status,404);
  assert.equal((await fetch(host+'/api/v1/worlds',{headers:{origin:frame}})).status,403);
  const {preinstalledPlugins}=JSON.parse(await readFile('apps/server/dist/bootstrap/index.json','utf8'));
  const plugins=(await api('/plugins')).items;
  const expected=preinstalledPlugins.map(p=>[p.id,'github',p.version,p.commit?{repository:p.repository,commit:p.commit}:
    {repository:p.repository,releaseId:p.releaseId,assetId:p.assetId,sha256:p.sha256},true,null]).sort();
  assert.deepEqual(plugins.map(p=>[p.id,p.source,p.version,p.github,p.enabled,p.error]),
    expected);
  const {sessionId}=await api('/world-sessions',{expectedRevision:1,worldId:'sr-world-driving-lesson',userCharacterId:'brother',openingId:'harbor'});
  const session='/sessions/'+sessionId;
  const runs=session+'/threads/main/runs';
  const before=await api(runs);
  const controller=new AbortController();
  const stream=await fetch(host+'/api/v1'+session+'/events',{signal:controller.signal});
  assert.match(stream.headers.get('content-type'),/event-stream/);
  assert.deepEqual((await api(session)).runtimeConfig.ui,{slots:[],messageRules:[],messageRuleOrder:[]});
  const view=await api(session+'/ui');
  assert.deepEqual(view.uiErrors,[]);
  assert.deepEqual(view.ui.find(row=>row.providerType==='world'&&row.providerId==='sr-world-driving-lesson').slots.map(s=>s.id),['driving']);
  assert.deepEqual(view.ui.filter(row=>row.providerType==='plugin').map(row=>row.providerId).sort(),
    preinstalledPlugins.map(plugin=>plugin.id).sort());
  assert.equal(view.ui.length,1+preinstalledPlugins.length);
  controller.abort();
  first.child.kill('SIGKILL');
  await first.exit;
  const second=boot();
  await second.ready();
  assert.deepEqual(await api(runs),before);
  assert.deepEqual((await api(session)).runtimeConfig.ui,{slots:[],messageRules:[],messageRuleOrder:[]});
  assert.equal(before.items.length,1);
  second.child.kill('SIGTERM');
  assert.equal((await second.exit)[0],0);
  assert.equal(await readFile(sentinel,'utf8'),'other');
  assert.ok(!(await readdir(root)).includes('.sr-v3.pid'));
  for(const url of [host,frame])await assert.rejects(fetch(url));
});
