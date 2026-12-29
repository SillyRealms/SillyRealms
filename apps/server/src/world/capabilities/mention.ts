import type {ProviderRef} from '@sillyrealms/contracts/plugin';
import {escapeUTF8} from 'entities';
import type {HistoryReader} from '../../platform/agent/history.js';
import type {CapabilityProvider,ContextContribution} from '../../platform/agent/capabilities.js';
import type {Material} from '../store/index.js';

export const key=(m:Material)=>m.kind+':'+m.id;
export const format=(m:Material,body:string)=>'【'+(m.kind==='character'?'角色':'世界书')+' · '+m.name+'】\n'+body;

export function match(entries:Material[],input:string,history:HistoryReader,provider:ProviderRef){
  const texts=[input,...(entries.length?history.recent(2).map(m=>m.content):[])];
  const hits=new Map<string,boolean>();
  function hit(word:string){
    if(!hits.has(word))hits.set(word,!!word.trim()&&texts.some(t=>t.includes(word)));
    return hits.get(word)!;
  }
  const decisions=new Map<string,string>(),pending=new Map<string,Material>();
  for(const item of entries){
    const rule=item.load,id=key(item),words=rule?.keywords;
    if(rule?.excludeKeywords?.some(hit)){decisions.set(id,'excluded');continue;}
    if(!words?.length||!(rule?.keywordLogic==='all'?words.every(hit):words.some(hit))){decisions.set(id,'miss');continue;}
    if(history.seen(provider,id)){decisions.set(id,'duplicate');continue;}
    if(!pending.has(id))pending.set(id,item);
  }
  if(pending.size){
    const delivered=history.successfulReferences(provider,[...pending.keys()]);
    for(const id of delivered)if(pending.delete(id))decisions.set(id,'duplicate');
  }
  return {fresh:[...pending.values()],decisions};
}

export function mention({fresh,decisions}:ReturnType<typeof match>):NonNullable<CapabilityProvider['dynamicContext']>{
  return async({signal},render,report)=>{
    signal.throwIfAborted();
    for(const [id,decision] of decisions)report?.(id,decision);
    if(!fresh.length)return [];
    if(!render)throw Error('RENDER_REQUIRED');
    const values=await render(fresh.map(key),signal);
    signal.throwIfAborted();
    const result:ContextContribution[]=[];
    for(const [i,item] of fresh.entries()){
      const body=values[i]!,id=key(item);
      if(!body.trim()){report?.(id,'empty');continue;}
      report?.(id,'included');
      result.push({key:id,title:item.name,detail:item.load!.keywords!.join('、'),retention:'history',dedup:true,
        content:'<material kind="'+item.kind+'" id="'+escapeUTF8(item.id)+'">\n'+escapeUTF8(format(item,body))+'\n</material>'});
    }
    return result;
  };
}
