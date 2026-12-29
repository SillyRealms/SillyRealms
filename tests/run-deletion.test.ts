import {expect,it} from 'vitest';
import {environment,observer} from './fixtures/session-sources.js';
import {service,platformStream,stream,sse} from './fixtures/server.js';
import {modelServer} from './fixtures/model-server.js';

it('authorizes a bodyless tail deletion, publishes only on success and uses remaining history on the next run',async()=>{
  const model=await modelServer('unicode','ok');
  let allowed=true;
  const {setup,call,request}=await service(model.url,async()=>allowed);
  const {session,sessionId,runs}=await setup();
  const path=runs+'/tail';
  const opening=await call(runs);
  const watch=platformStream(await request(session+'/events'));
  expect((await request(path,'DELETE')).status).toBe(400);
  const input='/a\n  第二行  ';
  const first=await call(runs,'POST',{agentId:'narrative',input});
  expect(first.text).toContain('去🏠');
  const usage=session+'/threads/main/usage';
  const previous=await call(usage);
  expect(previous.totalTokens).toBeGreaterThan(0);
  allowed=false;
  expect((await request(path,'DELETE')).status).toBe(403);
  allowed=true;
  expect((await request(path,'DELETE',undefined,{'X-SR-Binding':'invalid'})).status).toBe(403);
  for(const query of ['count=2','runId=','runId=%20x','runId=x%20','runId=x&runId=x','runId=x&unknown=y']){
    expect((await request(path+'?'+query,'DELETE')).status).toBe(400);
  }
  for(const id of ['missing',opening.items[0].id]){
    const response=await request(path+'?runId='+id,'DELETE');
    expect(response.status).toBe(409);
    expect(await response.json()).toMatchObject({errorCode:'RUN_CONFLICT'});
  }
  expect((await request(path,'DELETE',{runId:first.runId})).status).toBe(400);
  expect((await call(runs)).items[0].id).toBe(first.runId);
  const data=await call(path+'?runId='+first.runId,'DELETE');
  expect(data).toEqual({sessionId,timestamp:expect.any(Number),threadId:'main',deletedRunId:first.runId,latestRunId:opening.items[0].id,tipEntryId:opening.tipEntryId});
  expect(await watch.until('run.deleted')).toEqual(data);
  expect((await request(path+'?runId='+first.runId,'DELETE')).status).toBe(409);
  expect(await call(runs)).toEqual(opening);
  expect((await call(runs)).items[0].id).toBe(data.latestRunId);
  expect(await call(usage)).toMatchObject({totalTokens:previous.totalTokens,latestContext:null});
  expect((await request(runs+'/'+first.runId)).status).toBe(404);
  const second=await call(runs,'POST',{agentId:'narrative',input});
  expect(second.runId).not.toBe(first.runId);
  expect(model.requests[1]!.payload.messages).toEqual(model.requests[0]!.payload.messages);
  await call(session+'/threads','POST',{id:'another'});
  await watch.until('thread.created');
  expect(watch.events.filter(e=>e.event==='run.deleted')).toHaveLength(1);
  await watch.cancel();
},15000);

it('rejects busy and empty secondary threads and can delete a cancelled run without an assistant message',async()=>{
  const model=await modelServer('delay');
  const {setup,call,request}=await service(model.url);
  const {session,sessionId,runs}=await setup();
  const other=session+'/threads/other/runs';
  await call(session+'/threads','POST',{id:'other'});
  expect((await request(other+'/tail','DELETE')).status).toBe(400);
  const job=stream(await request(other,'POST',{agentId:'narrative',input:'stop'},sse));
  const {runId}=await job.until('accepted');
  expect((await request(other+'/tail','DELETE')).status).toBe(409);
  await call(other+'/'+runId+'/stop','POST',{});
  await job.until('result');
  const openingId=(await call(runs)).items[0].id;
  await expect(call(other+'/tail?runId='+openingId,'DELETE')).rejects.toThrow('RUN_CONFLICT');
  await expect(call(runs+'/tail?runId='+runId,'DELETE')).rejects.toThrow('RUN_CONFLICT');
  expect(await call(other+'/tail','DELETE')).toEqual({sessionId,timestamp:expect.any(Number),threadId:'other',deletedRunId:runId,latestRunId:null,tipEntryId:null});
  expect((await call(runs)).items).toHaveLength(1);
  await job.cancel();
},15000);

it('rolls back both activity timestamps and publishes no deletion if the session write fails',async()=>{
  const {runtime,open,add,services,sessions,events,thread,target}=await environment();
  add();
  const {runId}=await open().run({agentId:'story',input:'keep'},observer);
  const before=sessions.get(target.sessionId);
  const threads=thread.list(target.sessionId);
  const tip=thread.tip(target);
  const original=services.sessions;
  services.sessions={...original,touch(id){original.touch(id);throw Error('session fault');}};
  expect(()=>runtime.deleteTail(target.sessionId,target.threadId)).toThrow('session fault');
  expect(sessions.get(target.sessionId)).toEqual(before);
  expect(thread.list(target.sessionId)).toEqual(threads);
  expect(thread.tip(target)).toEqual(tip);
  expect(events.some(e=>e.name==='run.deleted')).toBe(false);
  services.sessions=original;
  let delivered=false;
  runtime.register('watch',{deleted:()=>{delivered=true;}});
  expect(()=>sessions.transaction(()=>{
    runtime.deleteTail(target.sessionId,target.threadId,runId);
    throw Error('rollback');
  })).toThrow('rollback');
  expect(runtime.busy()).toBe(false);
  expect(thread.tip(target)).toEqual(tip);
  expect(sessions.get(target.sessionId)).toEqual(before);
  expect(events.some(e=>e.name==='run.deleted')).toBe(false);
  expect(runtime.deleteTail(target.sessionId,target.threadId).deletedRunId).toBe(runId);
  expect(sessions.get(target.sessionId).updatedAt).toBeGreaterThan(before.updatedAt);
  expect(thread.list(target.sessionId).items[0]!.updatedAt).toBeGreaterThan(threads.items[0]!.updatedAt);
  expect(events.filter(e=>e.name==='run.deleted')).toHaveLength(1);
  expect(delivered).toBe(false);
  await expect.poll(()=>delivered).toBe(true);
});
