import {it,expect,onTestFinished} from 'vitest';
import {createScratch} from '../../infra/files/scratch.js';
import {openDatabase} from '../../infra/sqlite/connection.js';
import {installed,schema} from './store.js';
import {createPlugins} from './index.js';
import {hasPrivateData,privateData} from './data.js';
import {join} from 'node:path';
import {mkdir,writeFile,readFile,readdir} from 'node:fs/promises';
import {pluginSpec} from '@sillyrealms/contracts/plugin';

it.each([true,false])('rejects a legacy package without replacing the files, enabled flag (%s) or private data',async enabled=>{
  const dir=await createScratch(),db=openDatabase(dir);
  db.exec(schema);
  const id='test/legacy',version='1.0.0',file=join(dir.root,'plugins',id,version,'manifest.json');
  const source=JSON.stringify({id,version,name:'Legacy',specVersion:'0.2',
    runtime:{entry:'quickjs',path:'runtime/main.js',hooks:['run.completed']}});
  let calls=0;
  const app=createPlugins(db,dir.root,{inUse:()=>false,installPreset(){},
    inspect:async()=>{calls++;},prepareAttachment:()=>{calls++;return undefined;}});
  onTestFinished(async()=>{await app.close();db.close();await dir.dispose();});
  await mkdir(join(dir.root,'plugins',id,version),{recursive:true});
  await writeFile(file,source);
  const records=installed(db),store=privateData(db,id),key={scope:'settings',scopeId:'',key:'keep'};
  records.put(id,version,'local',enabled);
  await store.set({...key,value:123});
  const before=records.list(),saved=await store.get(key);
  await app.start();
  const row=app.list()[0]!;
  expect(row).toMatchObject({id,enabled,instanceId:null,error:'PLUGIN_SPEC_UNSUPPORTED',manifest:null,hooks:[]});
  expect(app.extension(id)).toMatchObject({enabled:false,failed:true});
  expect(()=>app.data(id)).toThrow('PLUGIN_INACTIVE');
  expect(await app.retry(id)).toEqual(row);
  expect(calls).toBe(0);
  expect(records.list()).toEqual(before);
  expect(await readFile(file,'utf8')).toBe(source);
  expect(await store.get(key)).toEqual(saved);
});

it('only writes package enablement and clears the entire origin on local replacement',async()=>{
  const dir=await createScratch(),db=openDatabase(dir);
  onTestFinished(async()=>{db.close();await dir.dispose();});
  db.exec(schema);
  const statements:string[]=[];
  const records=installed({...db,prepare(sql){
    statements.push(sql);
    return db.prepare(sql);
  }});
  const id='example/memory',github={repositoryId:'14122',repository:'Example/Memory',commit:'1'.repeat(40)};
  expect(()=>records.put(id,'1.2.0','github',true)).toThrow('PLUGIN_ORIGIN_CONFLICT');
  expect(()=>records.put(id,'1.2.0','local',true,github)).toThrow('PLUGIN_ORIGIN_CONFLICT');
  expect(()=>records.put(id,'1.2.0','github',true,{...github,repository:'other/memory'})).toThrow('GITHUB_PLUGIN_ID_MISMATCH');
  records.put(id,'1.2.0','github',true,github);
  const reserved=()=>db.prepare('SELECT disabled_capabilities AS value FROM plugins WHERE id=?').get(id)!.value;
  expect(reserved()).toBe('[]');
  const original='[{"kind":"tools","name":"unused"}]';
  db.prepare('UPDATE plugins SET disabled_capabilities=? WHERE id=?').run(original,id);
  records.enable(id,false);
  expect(records.list()[0]).not.toHaveProperty('disabled');
  const read=()=>db.prepare('SELECT enabled,version,source,metadata FROM plugins WHERE id=?').get(id)!;
  const previous=read();
  expect(previous).toMatchObject({enabled:0,version:'1.2.0',source:'github'});
  expect(JSON.parse(String(previous.metadata))).toEqual(github);
  expect(records.list()[0]?.install.github).toEqual(github);
  expect(()=>db.transaction(()=>{
    records.put(id,'1.3.0','local',false);
    throw Error('ABORT_INSTALL');
  })).toThrow('ABORT_INSTALL');
  expect(read()).toEqual(previous);
  records.put(id,'1.3.0','local',false);
  expect(read()).toEqual({version:'1.3.0',enabled:0,source:'local',metadata:'{}'});
  records.remove(id);
  expect(reserved()).toBe(original);
  expect(statements.some(sql=>sql.includes('disabled_capabilities'))).toBe(false);
});

it('replaces a commit snapshot with the verified Release identity and rejects mixed or incomplete origins',async()=>{
  const dir=await createScratch(),db=openDatabase(dir);
  onTestFinished(async()=>{db.close();await dir.dispose();});
  db.exec(schema);
  const records=installed(db),id='example/memory';
  const repo={repositoryId:'123',repository:'Example/Memory'};
  const snapshot={...repo,commit:'1'.repeat(40)};
  const asset={...repo,releaseId:'41',assetId:'78',sha256:'a'.repeat(64)};
  records.put(id,'1.2.0','github',true,snapshot);
  const received={...asset,checkedAt:123,notes:'Release notes'};
  records.put(id,'1.3.0','github',true,received);
  expect(installed(db).list()[0]?.install.github).toEqual(asset);
  for(const invalid of [{...snapshot,...asset},{...asset,assetId:'0'},{...asset,sha256:''}]){
    expect(()=>records.put(id,'1.4.0','github',true,invalid)).toThrow('PLUGIN_ORIGIN_CONFLICT');
  }
  expect(JSON.parse(String(db.prepare('SELECT metadata FROM plugins WHERE id=?').get(id)?.metadata))).toEqual(asset);
});

it('restores the plugin and its files before unregistering if clearing private data fails',async()=>{
  const dir=await createScratch(),db=openDatabase(dir);
  db.exec(schema);
  const id='demo/rollback',version='1.2.3',addr={scope:'settings',scopeId:'',key:'keep'};
  const file=join(dir.root,'plugins',id,version);
  const source=JSON.stringify({id,name:'Demo',version,specVersion:pluginSpec,pages:{home:'components/Home.tsx'}});
  let changes=0;
  const app=createPlugins(db,dir.root,{inUse:()=>false,inspect:async()=>{},prepareAttachment:()=>undefined,installPreset:()=>{}},
    {changed:()=>{changes++;}});
  onTestFinished(async()=>{await app.close();db.close();await dir.dispose();});
  await mkdir(join(file,'components'),{recursive:true});
  await writeFile(join(file,'manifest.json'),source);
  await writeFile(join(file,'components','Home.tsx'),'export default ()=>null;');
  installed(db).put(id,version,'local',true);
  await app.start();
  const current=app.list()[0]!;
  expect(current.error).toBeNull();
  await app.pin(id,current.installationRevision,true);
  const data=app.data(id);
  await data.set({...addr,value:42});
  db.exec("CREATE TEMP TRIGGER fail_delete BEFORE DELETE ON plugin_data BEGIN SELECT RAISE(ABORT,'DENIED'); END");
  await expect(app.uninstall(id,current.installationRevision!,true)).rejects.toThrow('DENIED');
  expect(await readFile(join(file,'manifest.json'),'utf8')).toBe(source);
  expect((await readdir(join(dir.root,'plugins'))).filter(n=>n.startsWith('.install-'))).toEqual([]);
  expect(await data.get(addr)).toMatchObject({value:42});
  expect(installed(db).list()).toHaveLength(1);
  expect(app.list()).toEqual([current]);
  expect(app.navigation().pinnedPlugins).toEqual([id]);
  expect(changes).toBe(0);
  db.exec('DROP TRIGGER fail_delete');
  await app.uninstall(id,current.installationRevision!,true);
  expect(installed(db).list()).toEqual([]);
  expect(app.navigation().pinnedPlugins).toEqual([]);
  expect(hasPrivateData(db,id)).toBe(false);
  expect(await privateData(db,id).get(addr)).toBeNull();
  expect(()=>data.get(addr)).toThrow('PLUGIN_NOT_FOUND');
  expect(changes).toBe(1);
});

it('isolates mismatched legacy GitHub metadata without executing, migrating or losing the uninstall handle',async()=>{
  const dir=await createScratch(),db=openDatabase(dir);
  db.exec(schema);
  const id='example/memory',version='1.0.0',file=join(dir.root,'plugins',id,version);
  const raw=JSON.stringify({repositoryId:'143',repository:'example/plugin-memory',commit:'1'.repeat(40),
    update:{version:'2.0.0',commit:'2'.repeat(40),specVersion:'0.2',checkedAt:1}});
  db.prepare("INSERT INTO plugins(id,version,source,metadata) VALUES(?,?,'github',?)").run(id,version,raw);
  let inspections=0;
  const app=createPlugins(db,dir.root,{inUse:()=>false,inspect:async()=>{inspections++;},prepareAttachment:()=>undefined,installPreset:()=>{}});
  onTestFinished(async()=>{await app.close();db.close();await dir.dispose();});
  await mkdir(join(file,'components'),{recursive:true});
  await writeFile(join(file,'manifest.json'),JSON.stringify({id,version,name:'Memory',specVersion:pluginSpec,pages:{settings:'components/Settings.tsx'}}));
  await writeFile(join(file,'components','Settings.tsx'),'export default ()=>null;');
  await app.start();
  app.ready();
  const row=app.list()[0]!;
  expect(row).toMatchObject({id,source:'github',instanceId:null,error:'GITHUB_PLUGIN_ID_MISMATCH',manifest:null});
  expect(row.github).toBeUndefined();
  expect(await app.retry(id)).toEqual(row);
  expect(inspections).toBe(0);
  expect(db.prepare('SELECT metadata FROM plugins WHERE id=?').get(id)?.metadata).toBe(raw);
  await app.uninstall(id,row.installationRevision!,false);
  expect(app.list()).toEqual([]);
});

it('stores unique positive pin positions on installations and clears them on uninstall',async()=>{
  const dir=await createScratch(),db=openDatabase(dir);
  onTestFinished(async()=>{db.close();await dir.dispose();});
  db.exec(schema);
  const records=installed(db),a='demo/a',b='demo/b';
  for(const id of [a,b])records.put(id,'1.0.0','local',false);
  const position=(id:string)=>db.prepare('SELECT pin_position FROM plugins WHERE id=?').get(id)?.pin_position;
  expect([position(a),position(b)]).toEqual([null,null]);
  records.pin(b,true);
  const update=db.prepare('UPDATE plugins SET pin_position=? WHERE id=?');
  for(const invalid of [0,-1,1.5,'invalid'])expect(()=>update.run(invalid,a)).toThrow(/CHECK/);
  expect(()=>update.run(1,a)).toThrow(/UNIQUE/);
  records.pin(a,true);
  records.pin(b,true);
  expect([position(b),position(a)]).toEqual([1,2]);
  records.pin(b,false);
  expect(position(b)).toBeNull();
  records.pin(b,true);
  expect(position(b)).toBe(3);
  records.remove(b);
  expect(position(b)).toBeNull();
  records.put(b,'1.0.0','local',false);
  expect(records.pins()).toEqual([a]);
});

it('restricts sources to local or GitHub and keeps raw rows without an enabled flag inactive',async()=>{
  const dir=await createScratch(),db=openDatabase(dir);
  onTestFinished(async()=>{db.close();await dir.dispose();});
  db.exec(schema);
  const put=db.prepare("INSERT INTO plugins(id,version,source) VALUES(?, '1.0.0', ?)");
  expect(()=>put.run('demo/a','builtin')).toThrow();
  put.run('demo/b','local');
  expect(installed(db).list()).toMatchObject([{enabled:false}]);
});

it('distinguishes uninstalled IDs from new IDs and rejects stale writes without exposing the old version',async()=>{
  const dir=await createScratch(),db=openDatabase(dir);
  onTestFinished(async()=>{db.close();await dir.dispose();});
  db.exec(schema);
  const records=installed(db),id='example/archive';
  const github={repository:id,repositoryId:'43',commit:'1'.repeat(40)};
  expect(records.exists(id)).toBe(false);
  records.put(id,'2.0.0','github',true,github);
  records.remove(id);
  records.enable(id,true);
  expect(records.exists(id)).toBe(true);
  expect(records.list()).toEqual([]);
  expect(db.prepare('SELECT enabled,deleted,version,metadata FROM plugins WHERE id=?').get(id))
    .toEqual({enabled:0,deleted:1,version:'2.0.0',metadata:JSON.stringify(github)});
  expect(()=>records.remove(id)).toThrow('PLUGIN_UNINSTALL_CONFLICT');
  records.put(id,'1.0.0','local',true);
  expect(records.list()).toEqual([{id,enabled:true,version:'1.0.0',source:'local',install:{github:undefined}}]);
  expect(()=>db.exec("UPDATE plugins SET deleted=1 WHERE enabled=1")).toThrow();
});
