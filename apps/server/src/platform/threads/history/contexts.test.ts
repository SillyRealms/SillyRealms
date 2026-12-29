import {expect,it} from 'vitest';
import {database,t,other,start,finish,lease,admission,answer} from '../testing/database.js';
import {zero} from '../types.js';

it('filters by outer type and role before paging, with cursors bound to the exact window and filters',async()=>{
  const {threads:s}=await database();
  for(let i=0;i<3;i++){
    const l=start(s,'r'+i);
    l.record.assistant(answer('a'+i));
    finish(l);
  }
  const window=s.history(t),reader=window.reader;
  const query={view:'effective',type:'context',provider:{providerType:'world' as const,providerId:'user'},limit:2} as const;
  const first=reader.page(query),cursor=first.cursor!;
  expect(first.items.map(x=>x.seq)).toEqual([1,4]);
  expect(reader.page({...query,cursor}).items.map(x=>x.seq)).toEqual([7]);
  expect(reader.page({...query,cursor}).cursor).toBeUndefined();
  expect(reader.page({view:'full',type:'message',role:'assistant'}).items.map(x=>x.seq)).toEqual([3,6,9]);
  expect(reader.page({view:'effective',type:'message',role:'user'}).items.map(x=>x.seq)).toEqual([2,5,8]);
  expect(()=>reader.page({view:'effective',type:'message',cursor})).toThrow('INVALID_CURSOR');
  expect(()=>reader.page({...query,provider:{providerType:'world',providerId:'other'},cursor})).toThrow('INVALID_CURSOR');
  expect(()=>reader.page({...query,view:'full',cursor})).toThrow('INVALID_CURSOR');
  expect(()=>reader.page({...query,...{key:'X'}})).toThrow();
  expect(()=>s.history(t).reader.page({...query,cursor})).toThrow('INVALID_CURSOR');
  const later=start(s,'later');finish(later);
  expect(reader.page({...query,limit:10}).items).toHaveLength(3);
  expect(s.contexts(t).items).toHaveLength(4);
});

it('scopes detail by target and effective range, restores it on tail deletion and rejects malformed entries',async()=>{
  const {threads:s,db,reopen}=await database();
  const side={...t,threadId:'side'};
  s.create(side);
  const l=lease(s);
  const input=admission(l);
  const first=input.contexts[0]!;
  const {contextIds,userEntryId}=l.record.accept({...input,contexts:[{...first,provider:{providerType:'plugin',providerId:'vendor/id'},payload:{...first.payload,detail:'reason'}}]});
  const entryId=contextIds[0]!;
  finish(l);
  expect(s.contexts(t).items).toEqual([{entryId,runId:'r',timestamp:0,provider:{providerType:'plugin',providerId:'vendor/id'},key:'X',title:'Title'}]);
  expect(s.contextDetail(t,entryId)).toEqual({entryId,content:'C',title:'Title',detail:'reason'});
  for(const target of [other,side])expect(()=>s.contextDetail(target,entryId)).toThrow('RECORD_NOT_FOUND');
  expect(()=>s.contextDetail(t,userEntryId)).toThrow('RECORD_NOT_FOUND');
  const next=start(s,'r2');
  next.record.compaction({summary:'S',usage:zero(),estimatedInput:100,coveredThroughEntryId:userEntryId,
    firstKeptEntryId:next.receipt.contextIds[0]!});
  finish(next);
  expect(s.history(t).reader.page({view:'full',type:'context'}).items).toHaveLength(2);
  expect(s.history(t).reader.page({view:'effective',type:'context',provider:{providerType:'plugin',providerId:'vendor/id'}}).items).toHaveLength(0);
  expect(s.history(t).reader.seen({providerType:'world',providerId:'user'},'X')).toBe(true);
  expect(()=>s.contextDetail(t,entryId)).toThrow('RECORD_NOT_FOUND');
  s.deleteTail(t);
  expect(s.contextDetail(t,entryId).detail).toBe('reason');
  db.prepare("UPDATE entries SET payload=json_object('message',json_extract(payload,'$.message')),ext_data=? WHERE id=?")
    .run('{"key":"X","provider":"fake"}',entryId);
  const restored=reopen().threads;
  expect(()=>restored.contexts(t)).toThrow();
});

it('keeps independent snapshots per entry and rejects partially written metadata',async()=>{
  const {threads:s,db}=await database();
  const l=lease(s),input=admission(l),base=input.contexts[0]!;
  const contexts=['旧标题','新标题'].map(title=>({...base,payload:{...base.payload,key:'资料:甲_1',title}}));
  const {contextIds}=l.record.accept({...input,contexts});
  finish(l);
  expect(s.contexts(t).items.map(row=>row.title)).toEqual(['旧标题','新标题']);
  expect(contextIds.map(id=>s.contextDetail(t,id))).toEqual(contextIds.map((entryId,i)=>({
    entryId,content:'C',title:contexts[i]!.payload.title,
  })));
  db.prepare("UPDATE entries SET payload=json_remove(payload,'$.title') WHERE id=?").run(contextIds[0]!);
  expect(()=>s.contexts(t)).toThrow();
  expect(()=>s.contextDetail(t,contextIds[0]!)).toThrow();
  expect(s.history(t).reader.seen({providerType:'world',providerId:'user'},'资料:甲_1')).toBe(true);
});
