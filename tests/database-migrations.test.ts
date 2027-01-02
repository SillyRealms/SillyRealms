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

it('creates and reopens a V12 workspace without migration',async()=>{
  const options=await launch();
  for(let attempt=0;attempt<2;attempt++){
    await (await start(options)).close();
    const file=await readFile(options.dataRoot+'/application.sqlite');
    expect(file.readUInt32BE(60)).toBe(12);
    expect(await readdir(options.dataRoot)).not.toContain('.migration-backup.sqlite');
  }
});

it.each([
  ['PRAGMA user_version=9','DATABASE_IDENTITY'],
  ['PRAGMA user_version=13','DATABASE_IDENTITY'],
  ['PRAGMA application_id=0','DATABASE_IDENTITY'],
  ['DROP TABLE world_sessions','DATABASE_INCOMPLETE'],
  ['ALTER TABLE world_sessions DROP COLUMN opening_id','DATABASE_SCHEMA_MISMATCH'],
  ['ALTER TABLE world_sessions ADD COLUMN obsolete TEXT','DATABASE_SCHEMA_MISMATCH'],
  ['DROP INDEX world_sessions_by_world','DATABASE_SCHEMA_MISMATCH'],
  ['DROP INDEX plugins_pin_position','DATABASE_SCHEMA_MISMATCH'],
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

async function legacyWorkspace(version:number,extra=''){
  const options=await launch(),root=options.dataRoot,file='application.sqlite';
  await mkdir(root);
  const before=openDatabase({root,file});
  try{
    before.exec(await readFile(new URL('./fixtures/schema-v10.sql',import.meta.url),'utf8'));
    before.exec(`INSERT INTO plugins(id,version,source,enabled) VALUES
      ('demo/legacy','1.0.0','local',1),('demo/disabled','1.0.0','local',0),('demo/other','1.0.0','local',0)`);
    before.exec("INSERT INTO plugin_data(plugin_id,scope,scope_id,key,value_json,created_at,updated_at) VALUES('demo/legacy','data','','key','123',1,2)");
    // V11 added only this table to the frozen V10 layout.
    if(version===11)before.exec(`CREATE TABLE plugin_pins (
  position INTEGER PRIMARY KEY,
  plugin_id TEXT NOT NULL UNIQUE REFERENCES plugins(id) ON DELETE CASCADE
) STRICT;
      INSERT INTO plugin_pins(position,plugin_id) VALUES(7,'demo/disabled'),(2,'demo/legacy');
      PRAGMA user_version=11;`);
    if(extra)before.exec(extra);
  }finally{before.close();}
  return options;
}

function expectLegacyPins(db:ReturnType<typeof openDatabase>,version:number){
  expect(db.prepare("SELECT 1 FROM pragma_table_info('plugins') WHERE name='pin_position'").get()).toBeUndefined();
  if(version===11)expect(db.prepare('SELECT * FROM plugin_pins ORDER BY position').all()).toEqual([
    {position:2,plugin_id:'demo/legacy'},{position:7,plugin_id:'demo/disabled'},
  ]);
  else expect(db.prepare("SELECT 1 FROM sqlite_schema WHERE name='plugin_pins'").get()).toBeUndefined();
}

it.each([10,11])('backs up V%d and preserves installations, data and pin order across V12 reopens',async source=>{
  const options=await legacyWorkspace(source),root=options.dataRoot;
  for(let i=0;i<2;i++){
    const app=await start(options);
    try{
      const response=await app.fetch(new Request(options.webOrigin+'/api/v1/plugins/navigation'));
      expect(JSON.parse(await response.text()).data).toEqual({
        items:[],pinnedPlugins:source===11?['demo/legacy','demo/disabled']:[],
      });
    }finally{await app.close();}
  }
  await copyFile(root+'/.migration-backup.sqlite',root+'/probe.sqlite');
  for(const [file,version] of [['application.sqlite',12],['probe.sqlite',source]] as const){
    const db=openDatabase({root,file});
    try{
      expect(db.prepare('PRAGMA user_version').get()?.user_version).toBe(version);
      expect(db.prepare('SELECT id,enabled FROM plugins ORDER BY id').all()).toEqual([
        {id:'demo/disabled',enabled:0},{id:'demo/legacy',enabled:1},{id:'demo/other',enabled:0},
      ]);
      expect(db.prepare('SELECT value_json FROM plugin_data').get()?.value_json).toBe('123');
      if(version===12){
        expect(db.prepare("SELECT 1 FROM sqlite_schema WHERE name='plugin_pins'").get()).toBeUndefined();
        expect(db.prepare('SELECT pin_position FROM plugins ORDER BY id').all().map(r=>r.pin_position))
          .toEqual(source===11?[7,2,null]:[null,null,null]);
      }else expectLegacyPins(db,source);
    }finally{db.close();}
  }
});

it.each([10,11])('restores V%d and its pins if final layout verification fails',async source=>{
  const options=await legacyWorkspace(source,'CREATE TABLE unexpected(id INTEGER PRIMARY KEY)');
  await expect(start(options)).rejects.toThrow('DATABASE_SCHEMA_MISMATCH');
  const after=openDatabase({root:options.dataRoot,file:'application.sqlite'});
  try{
    expect(after.prepare('PRAGMA user_version').get()?.user_version).toBe(source);
    expectLegacyPins(after,source);
  }finally{after.close();}
});
