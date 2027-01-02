import type {PluginSource} from '@sillyrealms/contracts/plugin';
import type {Statements,Storage} from '../../infra/sqlite/connection.js';
import {origin,matchesRepository,type Origin} from './github.js';

// Fresh and upgraded databases must have identical table SQL in sqlite_schema.
const pinPositionSchema=`ALTER TABLE plugins ADD COLUMN pin_position INTEGER
  CHECK(pin_position IS NULL OR (deleted=0 AND typeof(pin_position)='integer' AND pin_position>0));
CREATE UNIQUE INDEX plugins_pin_position ON plugins(pin_position) WHERE pin_position IS NOT NULL;`;

export const schema=`CREATE TABLE plugins (
  id TEXT PRIMARY KEY NOT NULL,
  version TEXT NOT NULL,
  source TEXT NOT NULL CHECK(source IN ('github','local')),
  enabled INTEGER NOT NULL DEFAULT 0 CHECK(enabled IN (0,1)),
  deleted INTEGER NOT NULL DEFAULT 0 CHECK(deleted IN (0,1) AND (deleted=0 OR enabled=0)),
  disabled_capabilities TEXT NOT NULL DEFAULT '[]'
    CHECK(json_valid(disabled_capabilities) AND json_type(disabled_capabilities)='array'),
  metadata TEXT NOT NULL DEFAULT '{}' CHECK(json_valid(metadata) AND json_type(metadata)='object')
);
${pinPositionSchema}
CREATE TABLE plugin_data (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  plugin_id TEXT NOT NULL, scope TEXT NOT NULL CHECK(length(scope)>0),
  scope_id TEXT NOT NULL, key TEXT NOT NULL CHECK(length(key)>0),
  value_json TEXT NOT NULL CHECK(json_valid(value_json)),
  sort INTEGER NOT NULL DEFAULT 0,
  version INTEGER NOT NULL DEFAULT 1 CHECK(version>0),
  created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL,
  UNIQUE(plugin_id,scope,scope_id,key)
);
CREATE INDEX idx_plugin_data_list ON plugin_data(plugin_id,scope,scope_id,sort,id);
`;

export function addPluginPins(db:Statements):undefined{
  db.exec(`CREATE TABLE plugin_pins (
  position INTEGER PRIMARY KEY,
  plugin_id TEXT NOT NULL UNIQUE REFERENCES plugins(id) ON DELETE CASCADE
) STRICT;`);
}

export function movePluginPins(db:Statements):undefined{
  db.exec(`${pinPositionSchema}
    UPDATE plugins SET pin_position=plugin_pins.position FROM plugin_pins
      WHERE plugins.id=plugin_pins.plugin_id AND plugins.deleted=0;
    DROP TABLE plugin_pins;`);
}

function metadata(id:string,raw:string):Origin|undefined{
  const value=JSON.parse(raw);
  const github=origin.safeParse(value);
  if(!github.success||!matchesRepository(id,github.data.repository))return;
  return github.data;
}
export function installed(db:Storage){
  function list(){
    return db.prepare('SELECT id,version,source,enabled,metadata FROM plugins WHERE deleted=0 ORDER BY id').all().map(r=>({
      id:String(r.id),version:String(r.version),source:r.source as PluginSource,enabled:r.enabled===1,
      install:{github:r.source==='github'?metadata(String(r.id),String(r.metadata)):undefined},
    }));
  }
  function exists(id:string){
    return !!db.prepare('SELECT 1 FROM plugins WHERE id=?').get(id);
  }
  function put(id:string,version:string,source:PluginSource,enabled:boolean,github?:Origin){
    const binding=github&&origin.safeParse(github).data;
    if((source==='github')!==!!github||github&&!binding)throw Error('PLUGIN_ORIGIN_CONFLICT');
    if(binding&&!matchesRepository(id,binding.repository))throw Error('GITHUB_PLUGIN_ID_MISMATCH');
    db.prepare(`INSERT INTO plugins(id,version,source,enabled,metadata) VALUES(?,?,?,?,?)
      ON CONFLICT(id) DO UPDATE SET version=excluded.version,source=excluded.source,enabled=excluded.enabled,
      metadata=excluded.metadata,deleted=0`).run(id,version,source,Number(enabled),JSON.stringify(binding??{}));
  }
  function enable(id:string,enabled:boolean){
    db.prepare('UPDATE plugins SET enabled=? WHERE id=? AND deleted=0').run(Number(enabled),id);
  }
  function remove(id:string){
    const result=db.prepare(`UPDATE plugins SET enabled=0,deleted=1,pin_position=NULL
      WHERE id=? AND deleted=0`).run(id);
    if(result.changes!==1)throw Error('PLUGIN_UNINSTALL_CONFLICT');
  }
  function pins(){
    return db.prepare('SELECT id FROM plugins WHERE pin_position IS NOT NULL ORDER BY pin_position').all().map(row=>String(row.id));
  }
  function pin(id:string,pinned:boolean){
    if(pinned)db.prepare(`UPDATE plugins SET pin_position=(
        SELECT COALESCE(MAX(pin_position),0)+1 FROM plugins WHERE pin_position IS NOT NULL)
      WHERE id=? AND deleted=0 AND pin_position IS NULL`).run(id);
    else db.prepare('UPDATE plugins SET pin_position=NULL WHERE id=? AND pin_position IS NOT NULL').run(id);
  }
  return {list,exists,put,enable,remove,pins,pin};
}
