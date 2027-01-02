import {it,expect} from 'vitest';
import {database,t,other,start,finish,answer} from '../testing/database.js';
import {createThreads} from '../index.js';

it('keeps source identity without exposing data for failed and interrupted calls',async()=>{
  const {threads}=await database();
  const lease=start(threads);
  const toolRef={providerType:'world' as const,providerId:'w',name:'read'};
  const builtin={builtin:true,name:'lookup'} as const;
  const calls=[{id:'a',modelName:'read',toolRef},{id:'b',modelName:'lookup',toolRef:builtin}];
  const {entryId:assistantEntryId}=lease.record.assistant({messageId:'batch',status:'complete',calls,
    message:{role:'assistant',timestamp:2,stopReason:'toolUse',
      content:calls.map(({id,modelName})=>({type:'toolCall',id,name:modelName,arguments:{}}))}});
  lease.record.toolResult({assistantEntryId,order:0,status:'failed',toolRef,data:{discard:true},message:{
    role:'toolResult',toolName:'read',toolCallId:'a',isError:true,content:[{type:'text',text:'failed'}],timestamp:3}});
  finish(lease);
  const run=threads.showRun(t,'r');
  expect(run.tools.map(tool=>tool.status)).toEqual(['failed','interrupted']);
  expect(run.tools.map(tool=>{
    if(tool.status==='running')throw Error('unsettled');
    return threads.toolDetail(t,'r',tool).provider;
  })).toEqual([
    {providerType:'world',providerId:'w',toolName:'read',data:null},
    {providerType:'builtin',providerId:null,toolName:'lookup',data:null},
  ]);
  expect(threads.getRun(t,'r').tools[1]?.toolRef).toEqual(builtin);
  expect(threads.contexts(t,{providerType:'world',toolName:'read'})).toEqual(threads.contexts(t));
});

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
      display:{label:'Read'},data:{custom:id+marker},message:{role:'toolResult',toolCallId:id,toolName:modelName,timestamp:3,
        content:[{type:'text',text:id+marker}],isError:false}});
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
  const provider={providerType:'plugin',providerId:'demo/p',toolName:'read',data:{custom:'second'+marker}};
  const row=db.prepare('SELECT payload,ext_data FROM entries WHERE id=?').get(query.resultEntryId)!;
  expect(JSON.parse(String(row.ext_data))).toEqual({tool:{assistantEntryId,order:1,status:'success',
    display:{label:'Read'}},provider});
  expect(JSON.parse(String(row.payload)).message).not.toHaveProperty('details');
  expect(JSON.stringify(threads.history(t).reader.page({view:'full'}))).not.toContain('"custom"');
  expect(threads.toolDetail(t,'r',query)).toEqual({toolCallId:'second',arguments:{id:'second',marker},
    content:[{type:'text',text:'second'+marker}],provider});
  expect(threads.showRun(t,'r').tools[0]).not.toHaveProperty('summary');
  expect(threads.getRun(t,'r').tools[0]?.display).toEqual({label:'Read'});
  expect(threads.getRun(t,'r').tools.map(item=>item.toolRef)).toEqual(calls.map(item=>item.toolRef));
  expect(()=>threads.toolDetail(other,'r',query)).toThrow('RECORD_NOT_FOUND');
  expect(()=>threads.toolDetail(t,'other',query)).toThrow('RECORD_NOT_FOUND');
  expect(()=>threads.toolDetail(t,'r',{...query,assistantEntryId:'end'})).toThrow('RECORD_NOT_FOUND');
  expect(()=>threads.toolDetail(t,'r',{...query,resultEntryId:queries[0]!.resultEntryId})).toThrow('RECORD_NOT_FOUND');
  threads.deleteTail(t);
  expect(()=>threads.toolDetail(t,'r',query)).toThrow('RECORD_NOT_FOUND');
});
