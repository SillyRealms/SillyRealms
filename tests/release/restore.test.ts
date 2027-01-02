import {expect,it,onTestFinished} from 'vitest';
import {createThreads,openDatabase} from '@sillyrealms/server/testing';
import {start} from '@sillyrealms/server';
import {readFile,cp,readdir} from 'node:fs/promises';
import {resolve,join} from 'node:path';
import {innBundle} from '../fixtures/shop.js';
import {service} from '../fixtures/server.js';
import {manifest,pack} from '../fixtures/plugins/index.js';
import {modelServer} from '../fixtures/model-server.js';
import {textConfig} from '../fixtures/model-credentials.js';

it('restores a closed workspace with a real save, encrypted credential boundary and original entries',async()=>{
  const model=await modelServer('ok','unchanged');
  const {call,options,server}=await service(model.url,undefined,undefined,{assetRoot:resolve('apps/server/dist/bootstrap')});
  await call('/worlds/import','POST',await innBundle());
  const {id}=await call('/api-model-configs','POST',textConfig);
  const {sessionId}=await call('/world-sessions','POST',{expectedRevision:1,worldId:'sr-world-xiaofanguan',userCharacterId:'keeper',openingId:'morning-service'});
  const path='/sessions/'+sessionId,thread=path+'/threads/main/runs';
  await call(path+'/ui');
  const {runtimeConfig}=await call(path,'PATCH',{ui:{op:'slot.enabled',target:{providerType:'world',providerId:'sr-world-xiaofanguan',id:'inn-header'},enabled:false}});
  const {runId}=await call(thread,'POST',{agentId:'narrative',input:'谈谈武学'});
  const original=await call(thread);
  expect(original.items).toHaveLength(2);
  expect(model.requests).toHaveLength(1);
  const {installId}=await call('/plugins/inspect','POST',await pack({...manifest,pages:{...manifest.pages,home:'components/Scene.tsx'}}));
  const {item:plugin}=await call('/plugins/install','POST',{installId});
  expect(plugin.enabled).toBe(true);
  await call('/plugins/'+plugin.id+'/enabled','PATCH',{enabled:false});
  await call('/plugins/'+plugin.id+'/pinned','PATCH',{installationRevision:plugin.installationRevision,pinned:true});
  await server.close();
  const root=options.dataRoot+'-restore';
  await cp(options.dataRoot,root,{recursive:true});
  expect((await readdir(root))).not.toContain('.sr-v3.pid');
  const database=await readFile(join(root,'application.sqlite'));
  expect(database.includes(textConfig.apiKey)).toBe(false);
  const db=openDatabase({root,file:'application.sqlite'});
  try{
    expect(db.prepare('pragma foreign_key_check').all()).toEqual([]);
    expect(db.prepare('pragma integrity_check').get()).toMatchObject({integrity_check:'ok'});
    const tables=db.prepare("SELECT name FROM pragma_table_list WHERE schema='main' AND name NOT LIKE 'sqlite_%'").all();
    const columns=Object.fromEntries(tables.map(({name})=>[name,db.prepare('SELECT name,hidden FROM pragma_table_xinfo(?)').all(name!)
      .map(row=>String(row.name)+(row.hidden?'*':'')).sort()]));
    expect(columns).toEqual(JSON.parse(await readFile('tests/fixtures/columns.json','utf8')));
    const t=createThreads(db),h=t.history({sessionId,threadId:'main'}).reader;
    const context=h.page({view:'full'}).items.find(row=>row.type==='context');
    expect(context).toMatchObject({provider:{providerType:'world',providerId:'sr-world-xiaofanguan'},runId,payload:{key:'lorebook:martial-world'}});
    if(context?.type!=='context')throw Error('context');
    expect(context.payload).toEqual({key:'lorebook:martial-world',title:expect.any(String),detail:expect.any(String),message:expect.any(Object)});
    expect(context).not.toHaveProperty('ext_data');
    expect(context.payload.message).toEqual({role:'user',timestamp:expect.any(Number),content:expect.stringContaining('武力体系')});
    expect(db.prepare("PRAGMA index_list('runs')").all()).toContainEqual(expect.objectContaining({name:'runs_active',unique:1,partial:1}));
  }finally{db.close();}
  const running=await start({...options,dataRoot:root});
  onTestFinished(running.close);
  async function get(path:string){
    const result=await running.fetch(new Request('http://localhost/api/v1'+path));
    expect(result.ok).toBe(true);
    return JSON.parse(await result.text()).data;
  }
  expect(await get(thread)).toEqual(original);
  expect((await get(path)).runtimeConfig.ui).toEqual(runtimeConfig.ui);
  expect((await get(path)).world.openingId).toBe('morning-service');
  expect((await get('/api-model-configs/'+id)).credentialStatus).toBe('missing');
  const restored=await get('/plugins');
  expect(restored.items).toContainEqual(expect.objectContaining({id:plugin.id,enabled:false}));
  expect(restored.items).toContainEqual(expect.objectContaining({id:'sillyrealms/state-memory',enabled:true}));
  expect(await get('/plugins/navigation')).toEqual({pinnedPlugins:[plugin.id],items:[]});
  expect(model.requests).toHaveLength(1);
},30000);
