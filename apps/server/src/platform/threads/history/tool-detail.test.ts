import {it,expect} from 'vitest';
import {database,t,other,start,finish,answer} from '../testing/database.js';
import {createThreads} from '../index.js';

it('omits arguments and result payloads from SQL reading rows and resolves only paired calls',async()=>{
  const {threads,db}=await database();
  const lease=start(threads);
  const marker='detail-only-'.repeat(10000);
  const calls=['first','second'].map(id=>({id,modelName:'read_p',toolRef:{providerType:'plugin' as const,providerId:'demo/p',name:'read'}}));
  const {entryId:assistantEntryId}=lease.record.assistant({messageId:'group',status:'complete',calls,
    message:{role:'assistant',timestamp:2,stopReason:'toolUse',content:[
      {type:'thinking',thinking:'plan'},{type:'text',text:'before'},
      ...calls.map(({id,modelName})=>({type:'toolCall' as const,name:modelName,id,arguments:{id,marker}}))]}});
  const queries=calls.map(({id,modelName,toolRef},order)=>{
    const {entryId:resultEntryId}=lease.record.toolResult({assistantEntryId,order,status:'success',toolRef,
      display:{label:'Read',summary:'ok'},message:{role:'toolResult',toolCallId:id,toolName:modelName,timestamp:3,
        content:[{type:'text',text:id+marker}],details:{internal:true},isError:false}});
    return {assistantEntryId,resultEntryId,toolCallId:id};
  });
  lease.record.assistant(answer('end','after'));
  finish(lease);

  const rows:unknown[]=[];
  const reader=createThreads({...db,prepare(sql){
    const stmt=db.prepare(sql);
    return new Proxy(stmt,{get(target,property){
      if(property!=='all'&&property!=='get')return Reflect.get(target,property);
      return (...args:Parameters<typeof stmt.get>)=>{
        const result=target[property](...args);
        rows.push(result);
        return result;
      };
    }});
  }});
  const view=reader.showRun(t,'r');
  expect(reader.showPage(t).items[0]).toEqual(view);
  expect(view.messages.slice(1)).toMatchObject([{content:'before',reasoning_content:'plan'},{content:'after'}]);
  expect(view.tools).toMatchObject(queries.map((query,order)=>({...query,order,label:'Read'})));
  expect(JSON.stringify(rows)).not.toContain('detail-only-');
  const query=queries[1]!;
  expect(threads.toolDetail(t,'r',query)).toEqual({toolCallId:'second',arguments:{id:'second',marker},
    content:[{type:'text',text:'second'+marker}]});
  expect(()=>threads.toolDetail(other,'r',query)).toThrow('RECORD_NOT_FOUND');
  expect(()=>threads.toolDetail(t,'other',query)).toThrow('RECORD_NOT_FOUND');
  expect(()=>threads.toolDetail(t,'r',{...query,assistantEntryId:'end'})).toThrow('RECORD_NOT_FOUND');
  expect(()=>threads.toolDetail(t,'r',{...query,resultEntryId:queries[0]!.resultEntryId})).toThrow('RECORD_NOT_FOUND');
  threads.deleteTail(t);
  expect(()=>threads.toolDetail(t,'r',query)).toThrow('RECORD_NOT_FOUND');
});
