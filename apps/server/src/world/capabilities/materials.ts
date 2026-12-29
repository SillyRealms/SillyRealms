import {dependencies} from '../../infra/templates/compiler.mjs';
import type {Body} from '../../platform/agent/capabilities.js';
import type {Material,WorldStore} from '../store/index.js';
import {key} from './mention.js';

type Path=readonly (string|number)[];
type Projection=WorldStore['projection'];
const groups=['lorebook','character'] as const;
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

export function resolveMaterials(read:Projection,id:string,fresh:Material[],paths:readonly Path[],
  definition:ReturnType<WorldStore['worlds']['definition']>|undefined,nodes:readonly {id:string;content:string}[]){
  const prompts=read.bodies(id,fresh);
  const bodies:Body[]=fresh.map(item=>({key:key(item),prompt:prompts.get(item.id)??''}));
  // Only the shipped instruction that formats a collection consumes rendered prompts.
  // All other nodes (including nested prompts) read the original card.
  if(definition)for(const group of ['characters','lorebook'] as const){
    const nodeIds=nodes.filter(n=>dependencies(n.content).some(([root,k])=>root==='world'&&k===group)).map(n=>n.id);
    if(!nodeIds.length)continue;
    definition[group].forEach((item,index)=>{
      if(('enabled' in item&&item.enabled===false)||(item.load?.mode??'always')!=='always'||!item.prompt?.includes('<%'))return;
      bodies.push({key:group+':'+item.id,prompt:item.prompt,path:['world',group,index,'prompt'],nodeIds});
    });
  }
  return {bodies,paths:[...paths,...bodies.flatMap(body=>dependencies(body.prompt))]};
}
