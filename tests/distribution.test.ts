import {test,expect,onTestFinished} from 'vitest';
import {openDatabase} from '@sillyrealms/server/testing';
import {start} from './fixtures/server.js';
import {writeFile,readFile,readdir,mkdir} from 'node:fs/promises';
import {join} from 'node:path';
import {launch} from './fixtures/server.js';
import {textConfig} from './fixtures/model-credentials.js';

test('public embedding initializes standard first, holds exclusive ownership, preserves selections and closes twice',async()=>{
  const options=await launch();
  const server=await start(options);
  onTestFinished(server.close);
  const get=async(path:string,body?:object,method='PATCH')=>{
    const res=await server.fetch(new Request('http://localhost/api/v1/'+path,body?
      {method,body:JSON.stringify(body),headers:{'Content-Type':'application/json'}}:{}));
    return JSON.parse(await res.text()).data;
  };
  await expect(start(options)).rejects.toThrow('DATA_ROOT_BUSY');
  expect(await get('app-settings')).toMatchObject({defaultAgentId:'narrative',defaultApiModelConfigId:null});
  await get('app-settings',{locale:'ja'});
  const model=await get('api-model-configs',textConfig,'POST');
  expect(model.id).toBeTruthy();
  expect(JSON.stringify(model)).not.toContain(textConfig.apiKey);
  const db=await readFile(join(options.dataRoot,'application.sqlite'));
  expect(db.readUInt32BE(60)).toBe(11);
  expect(db.readUInt32BE(68)).toBe(0x53525633);
  expect(db.includes(textConfig.apiKey)).toBe(false);
  await Promise.all([server.close(),server.close()]);
  expect((await server.fetch(new Request('http://localhost/health'))).status).toBe(503);
  const next=await start(options);
  onTestFinished(next.close);
  const prefs=JSON.parse(await (await next.fetch(new Request('http://localhost/api/v1/app-settings'))).text()).data;
  expect(prefs).toMatchObject({locale:'ja',defaultApiModelConfigId:model.id});
});
test('foreign data roots and previous application IDs are never opened for writes',async()=>{
  const options=await launch();
  await mkdir(options.dataRoot);
  const other=join(options.dataRoot,'old.db');
  await writeFile(other,'unrelated data');
  await expect(start(options)).rejects.toThrow('FOREIGN_DATA_ROOT');
  const old=Buffer.alloc(512);
  old.writeUInt32BE(54,60);old.writeUInt32BE(0x53525632,68);
  const dest=join(options.dataRoot,'application.sqlite');
  await writeFile(dest,old);
  await expect(start(options)).rejects.toThrow('DATABASE_IDENTITY');
  expect(await readFile(dest)).toEqual(old);
  old.writeUInt32BE(1,60);old.writeUInt32BE(0x53525633,68);
  await writeFile(dest,old);
  await expect(start(options)).rejects.toThrow('DATABASE_IDENTITY');
  expect(await readFile(dest)).toEqual(old);
  expect((await readdir(options.dataRoot)).sort()).toEqual(['application.sqlite','old.db']);
  expect(await readFile(other,'utf8')).toBe('unrelated data');
});
test('startup after corrupt distribution releases database, no credential or model access',async()=>{
  const opt=await launch();
  const path=join(opt.assetRoot,'index.json');
  const good=await readFile(path);
  await writeFile(path,'{"agents":[]}');
  await expect(start(opt)).rejects.toThrow();
  await writeFile(path,JSON.stringify({...JSON.parse(good.toString()),plugins:[{id:'x/y',version:'1',file:'broken.zip'}]}));
  await expect(start(opt)).rejects.toThrow();
  expect(await readdir(opt.dataRoot).catch(()=>[])).not.toContain('.sr-v3.pid');
  await writeFile(path,good);
  await expect(start({...opt,stageOrigin:opt.webOrigin})).rejects.toThrow('INVALID_ORIGIN');
  await (await start(opt)).close();
  expect(opt.credentials).toMatchObject({reads:0,probes:0});
});

test.each([4,5,6,8,9,12])('refuses a real v%d database before writing to the isolated root',async version=>{
  const options=await launch();
  const root=options.dataRoot,file='application.sqlite';
  await mkdir(root);
  const db=openDatabase({root,file});
  db.exec('PRAGMA application_id=0x53525633; PRAGMA user_version='+version+';');
  db.close();
  const before=await readFile(join(root,file));
  expect(before.readUInt32BE(60)).toBe(version);
  await expect(start(options)).rejects.toThrow('DATABASE_IDENTITY');
  expect(await readFile(join(root,file))).toEqual(before);
  expect(await readdir(root)).toEqual([file]);
});

test('keeps standard and copied definitions independent from the plugin inventory across restarts',async()=>{
  const options=await launch();
  let server=await start(options);
  onTestFinished(()=>server.close());
  const api=async(path:string,method='GET',body?:object)=>{
    const res=await server.fetch(new Request('http://localhost/api/v1/'+path,{method,headers:{'content-type':'application/json'},
      ...body&&{body:JSON.stringify(body)}}));
    const reply=JSON.parse(await res.text());
    expect(reply.success).toBe(true);
    return reply.data;
  };
  const item='agent-definitions/items/narrative';
  const first=await api(item);
  expect(first.definition).toMatchObject({plugins:[],specVersion:'1.1'});
  const copy=await api(item+'/copy','POST',{definition:{...first.definition,plugins:['demo/explicit']}});
  expect(copy.source).toBe('user');
  await server.close();
  server=await start(options);
  expect((await api('plugins')).items).toEqual([]);
  expect(await api(item)).toEqual(first);
  expect(await api('agent-definitions/items/'+copy.definition.id)).toMatchObject({source:'user',definition:{plugins:['demo/explicit']}});
});

test('rejects same-version databases with different constraints',async()=>{
  const options=await launch();
  await (await start(options)).close();
  const db=openDatabase({root:options.dataRoot,file:'application.sqlite'});
  db.exec('ALTER TABLE plugins ADD COLUMN unexpected TEXT');
  db.close();
  await expect(start(options)).rejects.toThrow('DATABASE_SCHEMA_MISMATCH');
});
