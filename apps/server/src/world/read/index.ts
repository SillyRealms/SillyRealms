import type {WorldDisplay} from '@sillyrealms/contracts/session';
import type {DirectoryItem} from '@sillyrealms/contracts/stage';
import {parseSRAssetUri} from '../../infra/files/package-path.js';
import type {WorldStore} from '../store/index.js';
import {createFiles,worldUI} from '../content/index.js';

export function createWorldRead({saves,worlds}:WorldStore,root:string) {
  const files=createFiles(root);
  function display(sessionId:string):WorldDisplay|null{
    const binding=saves.binding(sessionId);
    if(!binding)return null;
    const {worldId,userCharacterId,openingId}=binding;
    const {name,revision,cover,characters,resources}=worlds.presentation(worldId);
    return {id:worldId,name,revision,userCharacterId,openingId,...cover&&{cover},
      characters:characters.map(({id,name,avatar})=>({id,name,...avatar&&{avatar}})),
      resources:(resources??[]).map(({type,items})=>({type,items:items.map(({prompt:_prompt,...publicItem})=>publicItem)}))};
  }
  function source(id:string){
    const {name,revision,ui:raw}=worlds.ui(id);
    if(!raw)return;
    const ui=worldUI.parse(raw);
    const components=(ui.components??[]).map(({id,path})=>({id,path:parseSRAssetUri(path,'components')}));
    const item:DirectoryItem={providerType:'world',providerId:id,name,version:String(revision),
      components,slots:ui.slots??[],messageRules:ui.messageRules??[]};
    return {item,style:ui.style};
  }
  function declarations(id:string){return source(id)?.item;}
  async function directory(id:string,styleFailed?:()=>void){
    const entry=source(id);
    if(!entry)return;
    if(entry.style){
      const target=worlds.installed(id);
      try{entry.item.style=await files.style(target,entry.style);}
      catch{styleFailed?.();}
      worlds.verify(target);
    }
    return entry.item;
  }
  async function components(id:string,ids:readonly string[],expectedRevision?:number){
    const target=worlds.installed(id);
    if(expectedRevision!==undefined&&target.revision!==expectedRevision)throw Error('WORLD_CONFLICT');
    const result=await files.components(target,worlds.ui(id).ui,ids);
    worlds.verify(target);
    return result;
  }
  return {binding:saves.binding,display,declarations,directory,components,revision:worlds.revision};
}
export type WorldRead=ReturnType<typeof createWorldRead>;
