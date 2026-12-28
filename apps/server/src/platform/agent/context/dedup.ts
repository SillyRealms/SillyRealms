import type {HistoryWindow} from '../history.js';
import type {Diagnostic} from '../model.js';
import type {Prepared} from './prepare.js';

// Only committed entries in the frozen window count. Siblings never suppress one another.
export function deduplicate(prepared:Prepared,history:HistoryWindow|undefined,diagnostics:Diagnostic[]) {
  if(!history || !prepared.contributions.some(c=>c.dedup))return;
  const existing=new Map<string,Set<string>>();
  for(const {provider,key} of history.contextIdentities()){
    let keys=existing.get(provider);
    if(!keys)existing.set(provider,keys=new Set());
    keys.add(key);
  }
  prepared.contributions=prepared.contributions.filter(({dedup,entry,provider,index})=>{
    const {key}=entry.payload;
    if(!dedup||!existing.get(provider)?.has(key))return true;
    diagnostics.push({event:'context.skipped',provider,index,key,reason:'duplicate'});
    return false;
  });
}
