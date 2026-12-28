import type {ContextDetail,ContextItem,ContextEntries} from '@sillyrealms/contracts/session-events';
import type {Store} from '../store/index.js';
import {ensure,id} from '../types.js';
import {effectiveRanges} from './boundary.js';

function item(row:ReturnType<Store['contextRows']>[number]):ContextItem {
  const {entryId,runId,timestamp,providerId,key,title}=row;
  const base={entryId,runId,timestamp};
  if(row.legacy)return {...base,providerId:null,key:null,title:null};
  ensure(typeof key==='string'&&typeof title==='string'&&title.trim());
  return {...base,providerId,key:id(key),title};
}

function current(s:Store){
  s.thread();
  const tip=s.tip();
  const {ranges}=effectiveRanges(s,tip?.seq??0);
  return {throughEntryId:tip?.entryId??null,ranges};
}

export function contextList(s:Store):ContextEntries {
  return s.transaction(()=>{
    const {throughEntryId,ranges}=current(s);
    const items=ranges.flatMap(r=>s.contextRows(r.start,r.end).map(item));
    return {threadId:s.target.threadId,throughEntryId,items};
  });
}

export function contextDetail(s:Store,entryId:string):ContextDetail {
  return s.transaction(()=>{
    for(const {start,end} of current(s).ranges){
      const row=s.contextRow(start,end,entryId);
      if(!row)continue;
      const {title}=item(row);
      ensure(typeof row.content==='string'&&(row.detail===null||typeof row.detail==='string'));
      return {entryId,title,content:row.content,...row.detail&&{detail:row.detail}};
    }
    throw Error('RECORD_NOT_FOUND');
  });
}
