import type {JsonObject} from '@sillyrealms/contracts/stage';
import type {RunDataReader} from '../../platform/threads/index.js';
import type {WorldStore} from '../store/index.js';
import {runNamespace,runKey,snapshot} from '../state/schema/run.js';

export type RunData=(namespace:string)=>Pick<RunDataReader,'page'>;
type Binding=NonNullable<ReturnType<WorldStore['saves']['binding']>>;
export function project({worlds,projection,saves}:WorldStore,binding:Binding,
  {sessionId,languageName,runData}:{sessionId:string;languageName:string;runData:RunData},
  paths:readonly (readonly (string|number)[])[],definition?:ReturnType<WorldStore['worlds']['definition']>){
  const {worldId,userCharacterId}=binding;
  const needs=(scope:string)=>paths.some(([root,key])=>root==='state'&&(key===undefined||key===scope));
  const state=Object.fromEntries((['global','session','run'] as const).filter(needs).map(scope=>{
    if(scope!=='run')return [scope,saves.state(sessionId,scope).snapshot];
    const fields=projection.definitions(worldId,scope);
    const row=runData(runNamespace).page({key:runKey,limit:1}).items[0];
    return [scope,row?snapshot(row.value,fields):{}];
  }));
  return {
    ...paths.some(([root])=>root==='world')&&{world:{...(definition??worlds.definition(worldId)),...binding,
      user:projection.user(worldId,userCharacterId),system:{language:languageName}}},
    ...Object.keys(state).length>0&&{state},
  } as JsonObject;
}
