import {mkdir,readFile,readdir} from 'node:fs/promises';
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

it('creates and reopens a V10 workspace without migration',async()=>{
  const options=await launch();
  for(let attempt=0;attempt<2;attempt++){
    await (await start(options)).close();
    const file=await readFile(options.dataRoot+'/application.sqlite');
    expect(file.readUInt32BE(60)).toBe(10);
    expect(await readdir(options.dataRoot)).not.toContain('.migration-backup.sqlite');
  }
});

it.each([
  ['PRAGMA user_version=9','DATABASE_IDENTITY'],
  ['PRAGMA user_version=11','DATABASE_IDENTITY'],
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
