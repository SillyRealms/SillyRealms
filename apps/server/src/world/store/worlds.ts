import type {Storage} from '../../infra/sqlite/connection.js';
import type {Content,WorldCard} from '../content/card.js';
import type {Json} from '../state/schema/definition.js';
type Position={id:string;createdAt:number};
type Page={q?:string|undefined;tags:string[];limit:number;before?:Position|undefined};
type Summary=Position & Pick<Content,'name'|'publication'> & {cover:string|null;revision:number;updatedAt:number;
  coverMosaicEnabled:boolean;sessionCount:number;updateSourceId:string|null;tags:string[]};
const json=(x:unknown)=>x==null?null:JSON.stringify(x);
function metadata(d:Content,id:string){
  return [d.id,JSON.stringify(d.publication),d.publication.updateUrl&&d.id!==id?d.id:null,json(d.presentation),d.cover??null,
    JSON.stringify(d.characters),JSON.stringify(d.openings),json(d.lorebook),json(d.state),json(d.ui),json(d.resources),json(d.extensions)];
}
const summary=`SELECT w.id,w.name,w.cover,w.revision,w.publication_json,w.created_at,w.updated_at,w.update_source_id,
  json_type(w.extensions_json,'$.coverMosaicEnabled')='true' AS mosaic,
  (SELECT count(*) FROM world_sessions WHERE world_id=w.id) AS saves FROM worlds w`;

export function worlds(db:Storage) {
  function tags(ids:string[]) {
    const result=new Map<string,string[]>();
    for(const row of db.prepare(`SELECT a.world_id,t.name FROM world_tags a JOIN tags t ON t.id=a.tag_id
      WHERE world_id IN (SELECT value FROM json_each(?)) ORDER BY a.world_id,a.sort_order`).all(JSON.stringify(ids))){
      const id=String(row.world_id);
      if(!result.has(id)) result.set(id,[]);
      result.get(id)!.push(String(row.name));
    }
    return result;
  }
  function query(filter:string,args:(string|number)[],limit?:number):Summary[] {
    const rows=db.prepare(summary+filter+' ORDER BY w.created_at DESC,w.id DESC'+(limit?' LIMIT ?':''))
      .all(...args,...(limit?[limit]:[]));
    const byId=tags(rows.map(row=>String(row.id)));
    return rows.map(r=>({id:String(r.id),name:String(r.name),revision:Number(r.revision),cover:r.cover as string|null,
      publication:JSON.parse(String(r.publication_json)),tags:byId.get(String(r.id))??[],coverMosaicEnabled:r.mosaic===1,
      sessionCount:Number(r.saves),createdAt:Number(r.created_at),updatedAt:Number(r.updated_at),updateSourceId:r.update_source_id as string|null}));
  }
  function page({q,tags,limit,before}:Page) {
    const filters:string[]=[],args:(string|number)[]=[];
    if(q){ filters.push('instr(lower(w.name),lower(?))>0');args.push(q); }
    if(tags.length){
      filters.push(`w.id IN (SELECT a.world_id FROM world_tags a JOIN tags t ON t.id=a.tag_id
        WHERE t.name IN (SELECT value FROM json_each(?)) GROUP BY a.world_id HAVING count(*)=?)`);
      args.push(JSON.stringify(tags),tags.length);
    }
    if(before){filters.push('(w.created_at,w.id)<(?,?)');args.push(before.createdAt,before.id);}
    return query(filters.length?' WHERE '+filters.join(' AND '):'',args,limit);
  }
  function get(id:string) {
    const row=query(' WHERE w.id=?',[id])[0];
    if(!row) throw Error('WORLD_NOT_FOUND');
    return row;
  }
  function content(id:string) {
    const row=db.prepare(`SELECT id,source_id,revision,spec_version,name,publication_json,presentation_json,cover,characters_json,
      openings_json,lorebook_json,state_definition_json,ui_json,resources_json,extensions_json FROM worlds WHERE id=?`).get(id);
    if(!row) throw Error('WORLD_NOT_FOUND');
    const data:Record<string,unknown>={id,name:row.name,tags:tags([id]).get(id)??[]};
    if(row.cover!==null) data.cover=row.cover;
    for(const k of ['publication','presentation','characters','openings','lorebook','state_definition','ui','resources','extensions']){
      const raw=row[k+'_json'];
      if(raw!=null) data[k==='state_definition'?'state':k]=JSON.parse(String(raw));
    }
    return {specVersion:row.spec_version as WorldCard['specVersion'],data:data as Content,
      sourceId:String(row.source_id),revision:Number(row.revision)};
  }
  function readDefinition(worldId:string){
    const {specVersion,sourceId,revision,data}=content(worldId);
    return {...data,id:sourceId,specVersion,worldId,revision,tags:data.tags??[],resources:data.resources??[],lorebook:data.lorebook??[]};
  }
  // Only the most recently used installation is retained. Bindings and state are never cached.
  let cached:{createdAt:number;value:ReturnType<typeof readDefinition>}|undefined;
  function freeze(value:unknown){
    if(value&&typeof value==='object'){
      Object.freeze(value);
      for(const child of Object.values(value))freeze(child);
    }
  }
  function definition(worldId:string){
    const {revision,createdAt}=installed(worldId);
    if(cached?.value.worldId===worldId&&cached.createdAt===createdAt&&cached.value.revision===revision)return cached.value;
    const value=readDefinition(worldId);
    freeze(value);
    cached={createdAt,value};
    return value;
  }
  function setTags(id:string,names:string[]){
    db.prepare('DELETE FROM world_tags WHERE world_id=?').run(id);
    for(const [index,name] of [...new Set(names)].entries()){
      db.prepare('INSERT INTO tags(name) VALUES(?) ON CONFLICT(name) DO NOTHING').run(name);
      db.prepare('INSERT INTO world_tags(world_id,tag_id,sort_order) SELECT ?,id,? FROM tags WHERE name=?').run(id,index,name);
    }
    prune();
  }
  function prune(){db.exec('DELETE FROM tags WHERE NOT EXISTS (SELECT 1 FROM world_tags a WHERE a.tag_id=tags.id)');}
  function insert(id:string,card:WorldCard,state:Record<string,Json>){
    if(cached?.value.worldId===id)cached=undefined;
    const now=Date.now(),d=card.data;
    db.prepare(`INSERT INTO worlds(id,spec_version,name,source_id,publication_json,update_source_id,presentation_json,cover,
      characters_json,openings_json,lorebook_json,state_definition_json,ui_json,resources_json,extensions_json,state,created_at,updated_at)
      VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(id,card.specVersion,d.name,...metadata(d,id),JSON.stringify(state),now,now);
    setTags(id,d.tags??[]);
  }
  function replace(current:Summary,card:WorldCard) {
    const d=card.data;
    const fields=metadata({...d,extensions:{...d.extensions,coverMosaicEnabled:current.coverMosaicEnabled}},current.id);
    if(!db.prepare(`UPDATE worlds SET spec_version=?,source_id=?,publication_json=?,update_source_id=?,presentation_json=?,cover=?,
      characters_json=?,openings_json=?,lorebook_json=?,state_definition_json=?,ui_json=?,resources_json=?,extensions_json=?,
      revision=revision+1,updated_at=? WHERE id=? AND revision=?`).run(card.specVersion,...fields,Date.now(),current.id,current.revision).changes)
      throw Error('WORLD_CONFLICT');
  }
  function patch(id:string,revision:number,name:string,mosaic:boolean|undefined,labels:string[]|undefined){
    if(!db.prepare(`UPDATE worlds SET revision=revision+1,name=?,extensions_json=CASE WHEN ? IS NULL THEN extensions_json
      ELSE json_set(coalesce(extensions_json,'{}'),'$.coverMosaicEnabled',json(?)) END, updated_at=? WHERE id=? AND revision=?`)
      .run(name,json(mosaic),json(mosaic),Date.now(),id,revision).changes) throw Error('WORLD_CONFLICT');
    if(labels) setTags(id,labels);
    return get(id);
  }
  const locationQuery=`SELECT id,revision,created_at,publication_json->>'$.release.version' AS version FROM worlds`;
  function location(row:Record<string,unknown>){
    return {id:String(row.id),revision:Number(row.revision),createdAt:Number(row.created_at),version:String(row.version)};
  }
  function findInstall(id:string){
    const row=db.prepare(locationQuery+' WHERE id=?').get(id);
    return row&&location(row);
  }
  function installed(id:string){
    const target=findInstall(id);
    if(!target)throw Error('WORLD_NOT_FOUND');
    return target;
  }
  function verify(target:ReturnType<typeof installed>){
    const current=findInstall(target.id);
    if(!current||current.revision!==target.revision||current.createdAt!==target.createdAt||current.version!==target.version)
      throw Error('WORLD_REVISION_CONFLICT');
  }
  function revision(id:string){
    const row=db.prepare('SELECT revision FROM worlds WHERE id=?').get(id);
    if(!row)throw Error('WORLD_NOT_FOUND');
    return Number(row.revision);
  }
  function ui(id:string){
    const row=db.prepare('SELECT name,revision,ui_json FROM worlds WHERE id=?').get(id);
    if(!row)throw Error('WORLD_NOT_FOUND');
    return {name:String(row.name),revision:Number(row.revision),ui:JSON.parse(String(row.ui_json)) as NonNullable<Content['ui']>|null};
  }
  return {get,page,content,definition,revision,ui,patch,insert,replace,installed,findInstall,verify,
    candidates:(id:string,name:string)=>query(' WHERE w.id=? OR w.name=?',[id,name]),
    remove(id:string){
      if(cached?.value.worldId===id)cached=undefined;
      if(!db.prepare('DELETE FROM worlds WHERE id=?').run(id).changes)throw Error('WORLD_NOT_FOUND');prune();}};
}
