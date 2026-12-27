import {mkdir,readFile,readdir} from 'node:fs/promises';
import {expect,it} from 'vitest';
import {start} from '@sillyrealms/server';
import {openDatabase} from '@sillyrealms/server/testing';
import {launch} from './fixtures/server.js';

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

it('creates and reopens a V8 workspace without migration',async()=>{
  const options=await launch();
  for(let attempt=0;attempt<2;attempt++){
    await (await start(options)).close();
    const file=await readFile(options.dataRoot+'/application.sqlite');
    expect(file.readUInt32BE(60)).toBe(8);
    expect(await readdir(options.dataRoot)).not.toContain('.migration-backup.sqlite');
  }
});
