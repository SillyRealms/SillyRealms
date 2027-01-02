import {test,expect} from 'vitest';
import {service,platformStream,sse,stream} from './fixtures/server.js';
import {modelServer} from './fixtures/model-server.js';
import {installZip,manifest,pack,noHooks,script} from './fixtures/plugins/index.js';

function expectSameDeltas(job:ReturnType<typeof stream>,watch:ReturnType<typeof platformStream>){
  const received=job.events.filter(e=>e.event==='agent.delta').map(e=>e.data);
  const published=watch.events.filter(e=>e.event==='run.delta').map(({data})=>{
    const {messageId,offset,reasoningOffset,status,messages}=data;
    return {messageId,offset,reasoningOffset,status,messages};
  });
  expect(received.length).toBeGreaterThan(0);
  expect(received).toEqual(published);
  return received;
}

test('thread usage separates the latest model request, last settled run and lifetime after reopening',async()=>{
  const model=await modelServer('ok','note','cached','hold','note','missing');
  const {setup,call,request,server,options}=await service(model.url);
  const {session,runs}=await setup();
  const usage=()=>call(session+'/threads/main/usage');
  await call(runs,'POST',{agentId:'narrative',input:'first'});
  await installZip(call,await pack({...manifest,runtime:{...manifest.runtime,hooks:undefined}},noHooks()));
  await call(runs,'POST',{agentId:'plugin:demo/test#story',input:'continue'});
  const latest={inputTokens:20,outputTokens:4,cacheReadTokens:6,cacheWriteTokens:0,totalTokens:24,complete:true};
  const latestContext={inputTokens:10,outputTokens:2,cacheReadTokens:6,cacheWriteTokens:0,totalTokens:12};
  expect(await usage()).toMatchObject({inputTokens:30,cacheReadTokens:6,latestRunUsage:latest,latestContext});
  const pending=stream(await request(runs,'POST',{agentId:'narrative',input:'waiting'},sse));
  await pending.until('accepted');
  expect(await usage()).toMatchObject({latestRunUsage:latest,latestContext});
  model.release();
  await pending.until('result');
  expect(await usage()).toMatchObject({latestRunUsage:{inputTokens:10,cacheReadTokens:0},latestContext:{...latestContext,cacheReadTokens:0}});
  await call(runs+'/tail','DELETE');
  expect(await usage()).toMatchObject({inputTokens:40,cacheReadTokens:6,latestRunUsage:latest,latestContext});
  await call(runs,'POST',{agentId:'plugin:demo/test#story',input:'no usage on continuation'});
  expect(await usage()).toMatchObject({
    latestRunUsage:{inputTokens:10,complete:false},
    latestContext:{inputTokens:null,outputTokens:null,cacheReadTokens:null,cacheWriteTokens:null,totalTokens:null},
  });
  await call(runs+'/tail','DELETE');
  await server.close();
  const reopened=await service(model.url,undefined,undefined,options);
  expect(await reopened.call(session+'/threads/main/usage')).toMatchObject({
    inputTokens:50,cacheReadTokens:6,complete:false,latestRunUsage:latest,latestContext,
  });
},15000);

test('through loopback request/observation share admission, deltas and authoritative transcript',async()=>{
  const mock=await modelServer('ok','ok','ok');
  const {call,request,setup}=await service(mock.url);
  const {session,sessionId,runs}=await setup();
  const history=await call(runs);
  expect(history.items[0].messages[0].content).toBe('Hello Player');
  expect(mock.requests).toHaveLength(0);
  const watch=platformStream(await request(session+'/events'));
  const message='下午🍲'.repeat(150);
  const job=stream(await request(runs,'POST',{agentId:'narrative',input:message},sse));
  const accepted=await job.until('accepted');
  expect(accepted).toMatchObject({sessionId,threadId:'main',userEntryId:accepted.tipEntryId});
  const result=await job.until('result');
  expect(result).toMatchObject({runId:accepted.runId,status:'completed',text:'Okay'});
  const started=await watch.until('agent.started');
  expect(started).toEqual({executionId:expect.any(String),mode:'run',agentId:'narrative',caller:{type:'platform'},
    sessionId,threadId:'main',timestamp:expect.any(Number)});
  expect(await watch.until('run.settled')).toMatchObject({provider:'groq',model:'llama-3.1-8b-instant',
    runId:accepted.runId,status:'completed',stopReason:null});
  expect(await watch.until('agent.finished')).toEqual({...started,runId:accepted.runId,status:'completed',timestamp:expect.any(Number)});
  expect(watch.events.map(e=>e.event).filter(name=>!['run.delta','run.usage'].includes(name)))
    .toEqual(['agent.started','run.created','run.settled','agent.finished']);
  expect(job.events.every(e=>['accepted','agent.delta','agent.usage','result'].includes(e.event))).toBe(true);
  expectSameDeltas(job,watch);
  expect((await call(runs+'/'+accepted.runId)).messages.map((m:{content:string})=>m.content)).toEqual([message,'Okay']);
  expect((await call(runs)).items[0].id).toEqual(accepted.runId);
  const beforeTemporary=watch.events.length;
  expect((await call('/agent/execute','POST',{sessionId,agentId:'narrative',input:'临时'})).text).toBe('Okay');
  expect((await call('/agent/complete','POST',{sessionId,options:{maxOutputTokens:128},messages:[{role:'user',content:'direct'}]})).text).toBe('Okay');
  expect((await call(runs)).items).toHaveLength(2);
  await call(session+'/threads','POST',{id:'friend'});
  await watch.until('thread.created');
  expect(watch.events.slice(beforeTemporary).map(e=>e.event)).toEqual(['agent.started','agent.finished','agent.started','agent.finished','thread.created']);
  expect(watch.events.filter(v=>v.event==='run.created')).toHaveLength(1);
  expect((await call(session+'/threads/friend')).id).toBe('friend');
  await call(session+'/threads/friend','DELETE');
  await watch.until('thread.deleted');
  await watch.cancel();
},15000);

test('plugin UI, settings, source-bound private rows and stale instances',async()=>{
  const {call,request,setup}=await service();
  const {session,runs}=await setup();
  const P='/plugins/demo/test';
  await installZip(call,await pack());
  const setting=await call(P+'/pages/settings');
  expect(setting.entry).toBeTruthy();
  const view=await call(session+'/ui');
  const source=view.ui.find((row:{providerId:string})=>row.providerId==='demo/test');
  expect(source.providerType).toBe('plugin');
  const [item]=await call(session+'/ui/components','POST',{providerType:'plugin',providerId:'demo/test',version:source.version,components:source.components});
  const headers={'X-SR-Binding':item.binding.token};
  expect(item.files['components/Scene.tsx']).toContain('Widget');
  const key={key:'a',scope:'notes',scopeId:''};
  await call(P+'/data/set','POST',{...key,value:'hello'},headers);
  expect((await call(P+'/data/get','POST',key,headers)).value).toBe('hello');
  const data=runs+'/'+(await call(runs)).items[0].id+'/data/';
  expect((await request(data+'get','POST',{key:'k',namespace:'world'})).status).toBe(403);
  await call(data+'set','POST',{key:'k',value:123,version:0},headers);
  expect(await call(data+'get','POST',{key:'k'},headers)).toEqual({key:'k',version:1,value:123});
  expect(item.version).toBe(source.version);
  await call(P+'/retry','POST');
  const stale=await request(session+'/ui/components','POST',{providerType:'plugin',providerId:'demo/test',version:source.version,components:source.components});
  expect(await stale.json()).toMatchObject({success:false,errorCode:'STALE_COMPONENT'});
  expect((await request(data+'get','POST',{key:'k'},headers)).status).toBe(403);
  await call(P+'/enabled','PATCH',{enabled:false});
  expect((await call(session+'/ui')).ui.find((row:{providerId:string})=>row.providerId==='demo/test')).toBeUndefined();
});

test('both channels use UTF-16 offsets and terminal reasoning snapshot, temporary compaction has no entry',async()=>{
  const mock=await modelServer('unicode','ok','ok','ok','ok','ok','ok','ok','ok');
  const {call,request,setup}=await service(mock.url);
  const {runs,session,sessionId}=await setup();
  const watch=platformStream(await request(session+'/events'));
  const job=stream(await request(runs,'POST',{agentId:'narrative',input:'饭'.repeat(640)},sse));
  const result=await job.until('result');
  expect(await watch.until('run.settled')).toMatchObject({status:'completed'});
  const row=(await call(runs+'/'+result.runId)).messages.at(-1);
  expect(row).toMatchObject({content:'去🏠吃饭',reasoning_content:'想🧠了',status:'complete'});
  const deltas=expectSameDeltas(job,watch);
  expect(deltas.some(e=>e.reasoningOffset===3)).toBe(true);
  expect(deltas.some(e=>e.offset===3)).toBe(true);
  const temp=stream(await request('/agent/execute','POST',{input:'问'.repeat(630),agentId:'narrative',sessionId},sse));
  await temp.until('agent.compacting');
  expect(await temp.until('agent.compacted')).toEqual({entryId:null});
  await temp.until('result');
  expect((await call(runs)).items).toHaveLength(2);
  const formal=stream(await request(runs,'POST',{agentId:'narrative',input:'问'.repeat(635)},sse));
  await formal.until('agent.compacting');
  const summary=await formal.until('agent.compacted');
  expect(summary.entryId).toBeTruthy();
  await formal.until('result');
  expect(await watch.until('run.compacting')).toMatchObject({sessionId,threadId:'main'});
  expect(await watch.until('run.compacted')).toMatchObject({sessionId,threadId:'main',entryId:summary.entryId});
  await watch.cancel();
});
test('temporary tool progress stays on the invoking stream without a stored result identity',async()=>{
  const mock=await modelServer('note','ok');
  const {setup,request,call}=await service(mock.url);
  const {session,sessionId,runs}=await setup();
  await installZip(call,await pack());
  const watch=platformStream(await request(session+'/events'));
  const job=stream(await request('/agent/complete','POST',{
    sessionId,messages:[{role:'user',content:'private'}],plugins:[manifest.id],options:{maxOutputTokens:128},
  },sse));
  expect(await job.until('result')).toMatchObject({text:'Okay'});
  const tools=job.events.filter(e=>e.event==='agent.tool').map(e=>e.data.tool);
  expect(tools).toMatchObject([{status:'running'},{status:'success'}]);
  for(const tool of tools)expect(tool).not.toHaveProperty('resultEntryId');
  expect(job.events.filter(e=>e.event==='agent.usage')).toHaveLength(2);
  expect(await watch.until('agent.finished')).toMatchObject({mode:'complete',status:'completed'});
  expect(watch.events.map(e=>e.event)).toEqual(['agent.started','agent.finished']);
  await watch.cancel();
  expect((await call(runs)).items).toHaveLength(1);
});
test('consumer losing response in a tool run can read it from thread without another tool invocation',async()=>{
  const mock=await modelServer('note','hold');
  const {setup,request,call}=await service(mock.url);
  const {session,runs}=await setup();
  const data={providerType:'world',toolName:'spoof',items:[{id:'provider-only',tags:['x',1,false,null]}]};
  await installZip(call,await pack(manifest,script.replace("data:{id:'item'}",`data:${JSON.stringify(data)}`)));
  const watch=platformStream(await request(session+'/events'));
  const job=stream(await request(runs,'POST',{agentId:'plugin:demo/test#story',input:'go'},sse));
  const accepted=await job.until('accepted');
  const first=await job.until('agent.tool');
  expect(first.tool).toMatchObject({status:'running',label:'记录'});
  expect(first.tool).not.toHaveProperty('summary');
  await job.cancel();
  await watch.until('run.tool');
  const completed=(await watch.until('run.tool')).tool;
  expect(completed).toMatchObject({status:'success',label:'记录'});
  expect(completed).not.toHaveProperty('summary');
  mock.release();
  expect(await watch.until('run.settled')).toMatchObject({status:'completed',runId:accepted.runId});
  await watch.cancel();
  const view=await call(runs+'/'+accepted.runId);
  expect(view.tools).toHaveLength(1);
  expect(view.tools[0]).toMatchObject({status:'success',toolCallId:first.tool.toolCallId,assistantEntryId:first.tool.assistantEntryId});
  expect(view.tools[0]).not.toHaveProperty('summary');
  const {assistantEntryId,resultEntryId,toolCallId}=view.tools[0];
  const query={assistantEntryId,resultEntryId,toolCallId};
  const path=runs+'/'+accepted.runId+'/tool-details';
  expect(JSON.stringify(view)).not.toContain('saved-0');
  const provider={providerType:'plugin',providerId:'demo/test',toolName:'note',data};
  expect(await call(path,'POST',query)).toEqual({toolCallId,arguments:{},content:[{type:'text',text:'saved-0'}],provider});
  expect(JSON.stringify([view,watch.events,mock.requests])).not.toContain('provider-only');
  const contexts=session+'/threads/main/contexts';
  const ordinary=await call(contexts);
  expect(JSON.stringify(ordinary)).not.toContain('provider-only');
  expect(await call(contexts+'?providerType=world&toolName=spoof')).toEqual(ordinary);
  const selected=await call(contexts+'?providerType=plugin&toolName=note');
  expect(selected.items.at(-1)).toEqual({entryId:resultEntryId,runId:accepted.runId,timestamp:expect.any(Number),provider});
  expect(JSON.stringify(selected.providerNames)).not.toContain('provider-only');
  expect((await request(contexts+'?providerType=plugin')).status).toBe(400);
  expect((await request(contexts+'?providerType=plugin&toolName=note','GET',undefined,{'X-SR-Binding':'component'})).status).toBe(403);
  expect((await request(path,'POST',query,{'X-SR-Binding':'component'})).status).toBe(403);
  expect((await request(path,'POST',{...query,extra:true})).status).toBe(400);
  expect((await request(path,'POST',{...query,toolCallId:'missing'})).status).toBe(404);
  expect((await request(path.replace('/main/','/other/'),'POST',query)).status).toBe(404);
  expect((await call('/plugins/demo/test/data/get','POST',{key:'k',scope:'notes',scopeId:accepted.sessionId})).version).toBe(1);
  expect(mock.requests).toHaveLength(2);
  expect((await call(session+'/threads/main/usage')).totalTokens).toBe(24);
},10000);
test('management operations retain revisions, availability, ownership, and a single current-version export',async()=>{
  const {setup,request,call}=await service();
  const {session,sessionId,modelConfigId}=await setup();
  const def='/agent-definitions',story=def+'/items/narrative';
  const standard=await call(story);
  const result=await call(story,'PUT',{definition:{...standard.definition,name:'Edited'},expectedRevision:standard.revision});
  expect(result.definition.name).toBe('Edited');
  await call(story+'/reset','POST',{expectedRevision:result.revision,expectedReferenceCount:result.referenceCount});
  expect((await call(story)).definition.name).toEqual(standard.definition.name);
  const clone=await call(story+'/copy','POST',{});
  expect((await call(def+'/options?id='+clone.definition.id)).items[0].id).toBe(clone.definition.id);
  await call(def+'/items/'+clone.definition.id,'DELETE',{expectedRevision:clone.revision});
  expect((await call('/plugins')).items).toEqual([]);
  expect((await request('/api-model-configs?task=text-generation')).status).toBe(400);
  expect((await request('/api-model-configs?id='+modelConfigId)).status).toBe(400);
  expect((await call('/api-model-configs?limit=1')).items[0].id).toBe(modelConfigId);
  expect((await call('/api-model-configs/options/text?identity=1')).items[0].id).toBe(modelConfigId);
  expect((await request('/api-model-configs/'+modelConfigId,'DELETE')).status).toBe(409);
  expect((await call('/worlds/demo/session-count')).count).toBe(1);
  expect((await call('/worlds/demo/versions')).currentVersion).toBe('1.0.0');
  expect((await call('/world-sessions/'+sessionId)).sessionId).toBe(sessionId);
  const entry=await call('/worlds/demo');
  await call('/worlds/demo','PATCH',{name:'changed',expectedRevision:entry.revision});
  expect((await request('/worlds/demo/original')).status).toBe(404);
  const zip=Buffer.from(await (await request('/worlds/demo/export')).arrayBuffer());
  expect(zip.toString('ascii',0,2)).toBe('PK');
  expect((await request(session,'PATCH',{stage:{kind:'world'}})).status).toBe(400);
  expect((await call(session)).runtimeConfig.ui).toEqual({slots:[],messageRules:[],messageRuleOrder:[]});
  expect((await request('/worlds/demo','DELETE',{expectedSessionCount:0})).status).toBe(409);
  await call('/worlds/demo','DELETE',{expectedSessionCount:1,deleteSessions:true});
  expect((await request(session)).status).toBe(404);
});
