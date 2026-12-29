import {demo} from '../fixtures/extensions/skill-demo.mjs';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {spawn} from 'node:child_process';
import {createInterface} from 'node:readline';
import {cp,mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {webOrigin,stageOrigin,authHeader} from '@sillyrealms/contracts/native';

test('service in a clean directory, startup, host authentication, frame, package and shutdown',{timeout:90000},async t=>{
  const temp=await mkdtemp(join(tmpdir(),'sr-device-')),resources=join(temp,'app');
  t.after(()=>rm(temp,{recursive:true,force:true}));
  await cp('apps/android/build/content',resources,{recursive:true});
  const child=spawn(process.execPath,['runtime/service.cjs','3'],{cwd:resources,stdio:['ignore','inherit','inherit','pipe']});
  t.after(()=>{if(child.exitCode===null)child.kill();});
  const result=once(child,'exit');
  const socket=child.stdio[3],send=obj=>socket.write(JSON.stringify(obj)+'\n');
  const reply=(async()=>{
    const phases=[];
    for await(const line of createInterface({input:socket})){
      const event=JSON.parse(line);
      if(event.type!=='progress')return {event,phases};
      phases.push(event.phase);
    }
    throw Error('Service closed before ready');
  })();
  const token='local-fixture';
  send({type:'start',root:join(temp,'data'),resources,token});
  const {event,phases}=await Promise.race([reply,result]);
  assert.deepEqual(event,{type:'ready'});
  assert.deepEqual(phases,['workspace','themes','plugins','preinstall','content']);
  const api=webOrigin+'/api/v1/',headers={[authHeader]:token};
  assert.equal((await fetch(api+'deployment')).status,403);
  assert.equal((await fetch(stageOrigin+'/api/v1/deployment',{headers})).status,404);
  assert.equal((await fetch(webOrigin+'/frame.html')).status,404);
  assert.equal((await fetch(stageOrigin+'/frame.html')).status,200);
  assert.equal((await fetch(stageOrigin+'/esbuild.wasm',{method:'HEAD'})).status,200);
  const worlds=await (await fetch(api+'worlds',{headers})).json();
  assert.deepEqual(worlds.data.items.map(world=>world.id),['sr-world-driving-lesson']);
  {
    const path=api+'worlds/'+worlds.data.items[0].id;
    assert.equal((await fetch(path+'/original',{headers})).status,404);
    const result=await fetch(path+'/export',{headers});
    assert.match(result.headers.get('content-disposition'),/filename\*=UTF-8''.+\.zip/);
    assert.equal(Buffer.from(await result.arrayBuffer()).readUInt16BE(),0x504b);
  }
  const preview=await fetch(api+'plugins/inspect',{method:'POST',body:await demo(),headers:{...headers,'content-type':'application/zip'}});
  assert.equal(preview.status,200);
  const {data:{installId}}=await preview.json();
  const install=await fetch(api+'plugins/install',{method:'POST',body:JSON.stringify({installId}),headers:{...headers,'content-type':'application/json'}});
  assert.equal(install.status,201);
  const catalog=await (await fetch(api+'plugins',{headers})).json();
  const plugin=catalog.data.items.find(p=>p.id==='studio/shop');
  assert.equal(plugin.enabled,false);
  assert.deepEqual(plugin.skills.map(s=>s.name),['menu-pricing','receipt']);
  send({type:'stop'});
  assert.equal((await result)[0],0);
  for(const url of [webOrigin,stageOrigin])await assert.rejects(fetch(url));
});
