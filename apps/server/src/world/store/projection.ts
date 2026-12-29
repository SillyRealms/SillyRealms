import type {Storage} from '../../infra/sqlite/connection.js';
import type {Content} from '../content/card.js';
import type {StateScope,StateDefinition} from '../state/schema/definition.js';

type Kind='character'|'lorebook';
export type Material={
  kind:Kind;id:string;name:string;load:Content['characters'][number]['load'];
  title?:string;avatar?:string;
};

const columns={character:'w.characters_json',lorebook:"w.lorebook_json,'$.entries'"};
const enabled=(kind:Kind)=>kind==='lorebook'?" AND coalesce(m.value->>'enabled',1)<>0":'';

// Only pass metadata over the SQL boundary until the surviving material IDs are known.
export function projection(db:Storage){
  function materials(id:string,kind:Kind,mode:'always'|'onMention'|'onDemand'):Material[]{
    const rows=db.prepare(`SELECT m.value->>'id' AS id,m.value->>'name' AS name,m.value->>'title' AS title,
      m.value->>'avatar' AS avatar,m.value->'load' AS rule FROM worlds w,json_each(${columns[kind]}) m
      WHERE w.id=?${enabled(kind)} AND coalesce(m.value->>'$.load.mode','always')=?
      ORDER BY coalesce(m.value->>'$.load.order',0),m.key`).all(id,mode);
    return rows.map(r=>({kind,id:String(r.id),name:String(r.name||r.title||r.id),
      ...typeof r.title==='string'&&{title:r.title},...typeof r.avatar==='string'&&{avatar:r.avatar},
      load:r.rule==null?undefined:JSON.parse(String(r.rule))}));
  }
  function bodies(id:string,keys:readonly Material[]){
    const output=new Map<string,string>();
    for(const kind of ['lorebook','character'] as const){
      const ids=keys.filter(m=>m.kind===kind).map(m=>m.id);
      if(!ids.length)continue;
      const rows=db.prepare(`SELECT m.value->>'id' AS id,m.value->>'prompt' AS prompt
        FROM worlds w,json_each(${columns[kind]}) m WHERE w.id=?${enabled(kind)}
        AND m.value->>'id' IN (SELECT value FROM json_each(?))`).all(id,JSON.stringify(ids));
      for(const row of rows)output.set(String(row.id),String(row.prompt??''));
    }
    return output;
  }
  function user(id:string,userCharacterId:string){
    const row=db.prepare(`SELECT c.value->>'name' AS name FROM worlds w,json_each(w.characters_json) c
      WHERE w.id=? AND c.value->>'id'=? AND c.value->>'userSelectable'=1`).get(id,userCharacterId);
    if(!row)throw Error('INVALID_USER_CHARACTER');
    return {id:userCharacterId,name:String(row.name)};
  }
  function definitions(id:string,scope:StateScope):StateDefinition[]{
    const row=db.prepare('SELECT state_definition_json->? AS fields FROM worlds WHERE id=?').get(scope,id);
    return row?.fields?JSON.parse(String(row.fields)):[];
  }
  function resources(id:string){
    const rows=db.prepare(`SELECT g.value->>'type' AS type,g.value->>'prompt' AS prompt,
      (SELECT json_group_array(json_object('id',i.value->>'id','prompt',i.value->>'prompt'))
       FROM json_each(g.value,'$.items') i) AS items FROM worlds w,json_each(w.resources_json) g WHERE w.id=?`).all(id);
    return rows.map(r=>({type:String(r.type),...typeof r.prompt==='string'&&{prompt:r.prompt},
      items:JSON.parse(String(r.items)) as {id:string;prompt:string}[]}));
  }
  return {materials,bodies,user,definitions,resources};
}
