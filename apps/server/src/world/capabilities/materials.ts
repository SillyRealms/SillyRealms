import {dependencies} from '../../infra/templates/compiler.mjs';
import type {Body} from '../../platform/agent/capabilities.js';
import type {Material,WorldStore} from '../store/index.js';
import {key} from './mention.js';

type Path=readonly (string|number)[];
type Projection=WorldStore['projection'];
const groups=['lorebook','character'] as const;
const root={character:['world','characters'],lorebook:['world','lorebook','entries']};
export function candidates(read:Projection,id:string,mode:'onDemand'|'onMention'){
  const list=groups.flatMap(kind=>read.materials(id,kind,mode));
  if(mode==='onDemand')list.sort((a,b)=>(a.load?.order??0)-(b.load?.order??0));
  return list;
}

export function onDemand(read:Projection,id:string){
  const list=candidates(read,id,'onDemand');
  const prompts=read.bodies(id,list);
  return list.map(item=>({...item,prompt:prompts.get(item.id)??''})).filter(item=>item.prompt.trim()&&item.load?.description?.trim());
}

export function resolveMaterials(read:Projection,id:string,fresh:Material[],paths:readonly Path[]){
  const bodies:Body[]=[],used=new Set<string>(),requested=new Map<string,Path>();
  const available=new Map<Material['kind'],Material[]>();
  function add(path:Path){
    if(path[0]==='world')requested.set(JSON.stringify(path),path);
  }
  paths.forEach(add);
  function load(entries:{item:Material;path?:Path}[]){
    const values=read.bodies(id,entries.map(e=>e.item));
    for(const {item,path} of entries){
      const prompt=values.get(item.id)??'';
      bodies.push({key:key(item),prompt,...path&&{path}});
      dependencies(prompt).forEach(add);
    }
  }
  if(fresh.length)load(fresh.map(item=>({item})));
  // New paths discovered in reachable bodies are visited by the same iterator.
  for(const path of requested.values()){
    for(const kind of groups){
      const base=root[kind];
      if(!base.every((part,i)=>i>=path.length||path[i]===part))continue;
      if(!available.has(kind))available.set(kind,read.materials(id,kind,'always'));
      const items=available.get(kind)!;
      const index=path[base.length],field=path[base.length+1];
      if(index==='length')continue;
      const numeric=index!==undefined&&/^(0|[1-9]\d*)$/.test(String(index));
      if(numeric&&field!==undefined&&field!=='prompt')continue;
      const entries:{item:Material;path:Path}[]=[];
      for(const [i,item] of items.entries()){
        if(numeric&&Number(index)!==i||used.has(item.id))continue;
        used.add(item.id);
        entries.push({item,path:[...base,i,'prompt']});
      }
      if(entries.length)load(entries);
    }
  }
  const characters=available.get('character')?.map(({id,name,avatar})=>({id,name,...avatar!==undefined&&{avatar}}));
  const entries=available.get('lorebook')?.map(({id,title})=>({id,...title!==undefined&&{title}}));
  return {bodies,paths:[...requested.values()],characters,entries};
}
