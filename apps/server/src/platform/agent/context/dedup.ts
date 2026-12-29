import type {HistoryWindow} from '../history.js';
import type {Diagnostic} from '../model.js';
import type {Prepared} from './prepare.js';

// Only committed entries in the frozen window count. Siblings never suppress one another.
export function deduplicate(prepared:Prepared,history:HistoryWindow|undefined,diagnostics:Diagnostic[]) {
  if(!history || !prepared.contributions.some(c=>c.dedup))return;
  prepared.contributions=prepared.contributions.filter(({dedup,entry,provider,index})=>{
    const {key}=entry.payload;
    if(!dedup||!history.reader.seen(provider,key))return true;
    diagnostics.push({event:'context.skipped',provider,index,key,reason:'duplicate'});
    return false;
  });
}
