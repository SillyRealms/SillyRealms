import type {RunDataReader} from '../../platform/threads/index.js';
import type {WorldStore} from '../store/index.js';
import type {StateDefinition} from '../state/schema/definition.js';
import {runNamespace,runKey,snapshot,type Values} from '../state/schema/run.js';
import type {resolveMaterials} from './materials.js';

export type RunData=(namespace:string)=>Pick<RunDataReader,'page'>;
type Binding=NonNullable<ReturnType<WorldStore['saves']['binding']>>;
export function fields(definitions:StateDefinition[],values:Values,user:()=>string){
  const name=(s:string)=>s.replaceAll('{{user.name}}',user);
  return definitions.map(({id,type,description,rules})=>({
    id,type,description:name(description),
    ...(rules&&{rules:Object.fromEntries(Object.entries(rules).map(([k,text])=>[k,name(text)]))}),
    ...(Object.hasOwn(values,id)&&{value:values[id]!}),
  }));
}
export function project({projection,saves}:WorldStore,{worldId,openingId,userCharacterId}:Binding,
  {sessionId,languageName,runData}:{sessionId:string;languageName:string;runData:RunData},
  {paths,characters,entries}:ReturnType<typeof resolveMaterials>){
  function needs(...prefix:string[]){
    return paths.some(path=>prefix.every((part,i)=>path.length<=i+1||path[i+1]===part));
  }
  let player:ReturnType<typeof projection.user>|undefined;
  const user=()=>player??=projection.user(worldId,userCharacterId);
  function state(scope:'global'|'session'|'run'){
    const definitions=projection.definitions(worldId,scope);
    if(!definitions.length)return [];
    let values:Values;
    if(scope==='run'){
      const row=runData(runNamespace).page({key:runKey,limit:1}).items[0];
      values=row?snapshot(row.value,definitions):{};
    }else values=saves.state(sessionId,scope).snapshot;
    return fields(definitions,values,()=>user().name);
  }
  return {
    ...needs('system')&&{system:{language:languageName}},
    ...needs('user')&&{user:user()},...needs('openingId')&&{openingId},
    ...characters&&{characters},...entries&&{lorebook:{entries}},
    ...needs('resources')&&{resources:projection.resources(worldId)},
    ...needs('state')&&{state:Object.fromEntries((['global','session','run'] as const)
      .filter(scope=>needs('state',scope)).map(scope=>[scope,state(scope)]))},
  };
}
