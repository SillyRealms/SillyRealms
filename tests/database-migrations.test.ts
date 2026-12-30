import {copyFile,mkdir,readFile,readdir} from 'node:fs/promises';
import {expect,it} from 'vitest';
import {openDatabase} from '@sillyrealms/server/testing';
import {launch,start} from './fixtures/server.js';

it('rejects a V7 workspace before changing files or creating a migration backup',async()=>{
  const options=await launch();
  const root=options.dataRoot;
  const sql=await readFile(new URL('./fixtures/schema-v7.sql',import.meta.url),'utf8');
  await mkdir(root);
  const db=openDatabase({root,file:'application.sqlite'});
  try{db.exec(sql);}finally{db.close();}
  const path=root+'/application.sqlite';
  const original=await readFile(path);
  await expect(start(options)).rejects.toThrow('DATABASE_IDENTITY');
  expect((await readFile(path)).equals(original)).toBe(true);
  expect(await readdir(root)).toEqual(['application.sqlite']);
});

it('creates and reopens a V11 workspace without migration',async()=>{
  const options=await launch();
  for(let attempt=0;attempt<2;attempt++){
    await (await start(options)).close();
    const file=await readFile(options.dataRoot+'/application.sqlite');
    expect(file.readUInt32BE(60)).toBe(11);
    expect(await readdir(options.dataRoot)).not.toContain('.migration-backup.sqlite');
  }
});

it.each([
  ['PRAGMA user_version=9','DATABASE_IDENTITY'],
  ['PRAGMA user_version=12','DATABASE_IDENTITY'],
  ['PRAGMA application_id=0','DATABASE_IDENTITY'],
  ['DROP TABLE world_sessions','DATABASE_INCOMPLETE'],
  ['ALTER TABLE world_sessions DROP COLUMN opening_id','DATABASE_SCHEMA_MISMATCH'],
  ['ALTER TABLE world_sessions ADD COLUMN obsolete TEXT','DATABASE_SCHEMA_MISMATCH'],
  ['DROP INDEX world_sessions_by_world','DATABASE_SCHEMA_MISMATCH'],
  ['CREATE TABLE extra (id INTEGER PRIMARY KEY)','DATABASE_SCHEMA_MISMATCH'],
])('rejects an incompatible workspace without mutation after %s',async(sql,code)=>{
  const options=await launch();
  await (await start(options)).close();
  const root=options.dataRoot,file='application.sqlite';
  const db=openDatabase({root,file});
  try{db.exec(sql);}finally{db.close();}
  const path=root+'/'+file;
  const before=await readFile(path),files=(await readdir(root)).sort();
  await expect(start(options)).rejects.toThrow(code);
  expect((await readFile(path)).equals(before)).toBe(true);
  expect((await readdir(root)).sort()).toEqual(files);
});

it('backs up a real V10 layout, preserves legacy records and data, and reopens V11',async()=>{
  const options=await launch(),root=options.dataRoot,file='application.sqlite';
  await mkdir(root);
  const before=openDatabase({root,file});
  try{
    before.exec(await readFile(new URL('./fixtures/schema-v10.sql',import.meta.url),'utf8'));
    before.exec("INSERT INTO plugins(id,version,source,enabled) VALUES('demo/legacy','1.0.0','local',1)");
    before.exec("INSERT INTO plugin_data(plugin_id,scope,scope_id,key,value_json,created_at,updated_at) VALUES('demo/legacy','data','','key','123',1,2)");
  }finally{before.close();}
  for(let i=0;i<2;i++)await (await start(options)).close();
  for(const [name,version] of [[file,11],['.migration-backup.sqlite',10]] as const){
    if(version===10)await copyFile(root+'/'+name,root+'/probe.sqlite');
    const db=openDatabase({root,file:version===10?'probe.sqlite':file});
    try{
      expect(db.prepare('PRAGMA user_version').get()?.user_version).toBe(version);
      expect(db.prepare('SELECT id,enabled FROM plugins').get()).toMatchObject({id:'demo/legacy',enabled:1});
      expect(db.prepare('SELECT value_json FROM plugin_data').get()?.value_json).toBe('123');
      if(version===11)expect(db.prepare('SELECT * FROM plugin_pins').all()).toEqual([]);
      else expect(db.prepare("SELECT 1 FROM sqlite_schema WHERE name='plugin_pins'").get()).toBeUndefined();
    }finally{db.close();}
  }
});
it('rolls back the V11 transaction if final layout verification fails',async()=>{
  const options=await launch(),root=options.dataRoot,file='application.sqlite';
  await mkdir(root);
  const before=openDatabase({root,file});
  try{
    before.exec(await readFile(new URL('./fixtures/schema-v10.sql',import.meta.url),'utf8'));
    before.exec('CREATE TABLE unexpected(id INTEGER PRIMARY KEY)');
  }finally{before.close();}
  await expect(start(options)).rejects.toThrow('DATABASE_SCHEMA_MISMATCH');
  const after=openDatabase({root,file});
  try{
    expect(after.prepare('PRAGMA user_version').get()?.user_version).toBe(10);
    expect(after.prepare("SELECT 1 FROM sqlite_schema WHERE name='plugin_pins'").get()).toBeUndefined();
  }finally{after.close();}
});
