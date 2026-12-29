import {expect,it} from 'vitest';
import {createThreads} from '@sillyrealms/server/testing';
import {environment,observer} from '../fixtures/session-sources.js';
import {open,unlink} from 'node:fs/promises';
import {join} from 'node:path';

it('recovers a real executed effect with no committed result exactly once',async()=>{
  const {thread,db,target,deps,open:session,requests,definition}=await environment();
  definition.plugins=[];
  const lease=thread.acquire(target,'r',new AbortController().signal);
  lease.record.accept({executionId:'r',agentId:'story',target:lease.history.target,contexts:[],
    input:{role:'user',content:'begin',timestamp:1}});
  lease.record.assistant({messageId:'a',status:'complete',calls:[{id:'c',modelName:'write_demo',toolRef:{providerType:'plugin',providerId:'demo/demo',name:'write'}}],
    message:{role:'assistant',content:[{type:'toolCall',id:'c',name:'write_demo',arguments:{}}],timestamp:2,stopReason:'toolUse'}});
  const path=join(deps.root,'effect');
  const effect=await open(path,'wx');
  await effect.write('once');await effect.close();
  lease.release();
  const again=createThreads(db);
  expect(again.host.recover()).toHaveLength(1);
  expect(again.host.recover()).toEqual([]);
  expect(again.history(target).reader.page({view:'full'}).items.at(-1)).toMatchObject({role:'toolResult',payload:{message:{toolName:'write_demo'}},ext_data:{tool:{status:'interrupted'}}});
  expect(again.getRun(target,'r')).toMatchObject({stopReason:'server_shutdown',tools:[{order:0,toolRef:{providerType:'plugin',providerId:'demo/demo',name:'write'},status:'interrupted'}]});
  expect(requests).toHaveLength(0);
  expect((await session().run({agentId:'story',input:'next'},observer)).status).toBe('completed');
  expect(requests).toHaveLength(1);
  await unlink(path);
});
it('SQLite full during acceptance rolls back and permits a later independent turn',async()=>{
  const {db,thread,target,open,requests,definition}=await environment();
  definition.plugins=[];
  const count=db.prepare('PRAGMA page_count').get()!.page_count;
  db.exec('PRAGMA max_page_count='+count);
  try{
    await expect(open().run({agentId:'story',input:'x'.repeat(2000000)},observer)).rejects.toMatchObject({errcode:13});
    expect(thread.tip(target)).toBeNull();
    expect(requests).toHaveLength(0);
    expect(thread.active(target)).toBeNull();
  }finally{db.exec('PRAGMA max_page_count=2147483646');}
  expect((await open().run({agentId:'story',input:'ready'},observer)).status).toBe('completed');
});
