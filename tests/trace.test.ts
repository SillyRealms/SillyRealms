import {it,expect} from 'vitest';
import {join} from 'node:path';
import {mkdir,readFile,readdir,writeFile,rmdir} from 'node:fs/promises';
import {service,stream} from './fixtures/server.js';
import {modelServer,response as deferredResponse} from './fixtures/model-server.js';
import {installZip,pack,manifest,script} from './fixtures/plugins/index.js';
import {choice} from './fixtures/world.js';

const on={'X-SR-Trace':'1'};
it('traces actual requests, commits and hook owners without leaking to a different session or the SDK',async()=>{
  const model=await modelServer('ok','note','ok','ok','ok');
  const {setup,call,request,options}=await service(model.url);
  const {session,sessionId,runs}=await setup(),base=session+'/traces';
  await call(runs,'POST',{agentId:'narrative',input:'unobserved'});
  const path=join(options.dataRoot,'.runtime','observation');
  expect(await readdir(path)).toEqual([]);
  await installZip(call,await pack());
  const ui=(await call(session+'/ui')).ui.find((row:{providerId:string})=>row.providerId==='demo/test');
  const [owner]=await call(session+'/ui/components','POST',{providerType:'plugin',providerId:'demo/test',version:ui.version,components:ui.components});
  const plugin={...on,'X-SR-Binding':owner.binding.token};
  const result=await call(runs,'POST',{agentId:'plugin:demo/test#story',input:'hello'},on);
  expect(result.status).toBe('completed');
  await call('/agent/execute','POST',{agentId:'narrative',sessionId,input:'temp'},plugin);
  await call('/agent/complete','POST',{sessionId,options:{maxOutputTokens:128},messages:[{role:'user',content:'direct'}]},plugin);
  await expect.poll(async()=> (await call(base)).items.filter((r:{status:string;pendingNodes:number})=>r.status==='completed'&&!r.pendingNodes).length).toBe(3);
  expect((await call(base+'/sources')).items.map((s:{source:{name:string};count:number})=>[s.source.name,s.count])).toEqual([['Demo',2],['Platform',1]]);
  const first=await call(base+'?source=%5B%22plugin%22%2C%22demo%2Ftest%22%5D&limit=1');
  expect(first.items[0]).toMatchObject({mode:'complete',threadId:null,agentId:null});
  expect((await call(base+'/'+first.items[0].executionId)).supported).toEqual(expect.arrayContaining(['agentStarted','agentFinished','beforeModelRequest','afterModelRequest']));
  const next=await call(base+'?source=%5B%22plugin%22%2C%22demo%2Ftest%22%5D&cursor='+first.cursor);
  expect(next.items[0]).toMatchObject({mode:'execute',threadId:'main',agentId:'narrative'});
  expect((await call(base+'/'+next.items[0].executionId)).supported).toHaveLength(6);
  const run=base+'/'+result.runId;
  const timeline=await call(run+'?limit=100');
  expect(timeline.execution.usage).toEqual(result.usage);
  expect(timeline.supported).toHaveLength(8);
  expect(timeline.supported).toContain('agentFinished');
  expect(timeline.triggered).not.toContain('runInterruptRequested');
  expect(JSON.stringify(timeline)).not.toContain('hello');
  const nodes=timeline.items;
  expect(nodes.filter((n:{kind:string;meta:{name:string;phase:string}})=>n.kind==='model').map((n:{kind:string;meta:{name:string;phase:string}})=>n.meta.phase)).toEqual(['initial','continuation']);
  expect(nodes.find((n:{kind:string;meta:{name:string;phase:string}})=>n.kind==='tool').meta.name).toBe('demo/test.note');
  const page=await call(run+'?limit=3');
  expect((await call(run+'?cursor='+page.cursor)).items[0]).toEqual(nodes[3]);
  const detail=run+'/nodes/'+nodes.find((n:{kind:string;meta:{name:string;phase:string}})=>n.kind==='model').nodeId;
  expect((await call(detail)).parts).toEqual(['request','response']);
  const raw=await call(detail+'/payload?part=request');
  expect(JSON.parse(raw.content)).toEqual(model.requests[1]!.payload);
  expect(raw.content).not.toContain('sensitive-value');
  const response=await call(detail+'/payload?part=response');
  expect(JSON.parse(response.content)).toMatchObject({
    message:{stopReason:'toolUse',content:[{type:'toolCall',name:'note_demo_test',arguments:{}}]},
    usage:{inputTokens:10,outputTokens:2,totalTokens:12}
  });
  const hook=run+'/nodes/'+nodes.find((n:{kind:string;meta:{name:string;phase:string}})=>n.meta.name==='agentFinished').nodeId;
  const stop=await call(hook);
  expect(stop.children[0]).toMatchObject({status:'completed',meta:{participant:{providerType:'plugin',providerId:'demo/test',version:'1.0.0',name:'Demo'}}});
  expect(JSON.parse((await call(hook+'/payload?part=input')).content).runId).toBe(result.runId);
  const other=(await call('/world-sessions','POST',choice)).sessionId;
  for(const route of [run,detail,detail+'/payload?part=request']){
    expect((await request(route.replace(sessionId,other))).status).toBe(404);
    expect((await request(route,'GET',undefined,plugin)).status).toBe(403);
  }
},20000);

it('streams to the caller while tracing only the request and one complete, pageable response',async()=>{
  const gate=deferredResponse('尾🌿'.repeat(12000));
  const model=await modelServer(async emit=>{
    emit('开头');
    await gate.wait;
    emit(gate.text);
  });
  const {request,setup,call}=await service(model.url);
  const {session,runs}=await setup();
  const job=stream(await request(runs,'POST',{agentId:'narrative',input:'stream'},{...on,accept:'text/event-stream'}));
  const {runId}=await job.until('accepted');
  expect(await job.until('agent.delta')).toMatchObject({status:'streaming',messages:[{delta:{content:'开头'}}]});
  const path=session+'/traces/'+runId;
  await expect.poll(async()=>(await call(session+'/traces')).items[0]?.status).toBe('running');
  const modelNode=async()=>(await call(path)).items.find((n:{kind:string})=>n.kind==='model');
  await expect.poll(async()=>(await modelNode())?.status).toBe('running');
  const detail=path+'/nodes/'+(await modelNode()).nodeId;
  await expect.poll(async()=>(await call(detail)).parts).toEqual(['request']);
  const payload=detail+'/payload?part=response';
  expect((await request(payload)).status).toBe(404);
  gate.release();
  const text='开头'+gate.text;
  expect((await job.until('result')).text).toBe(text);
  await expect.poll(async()=>(await modelNode()).status).toBe('completed');
  expect((await call(detail)).parts).toEqual(['request','response']);
  let page=await call(payload),content=page.content;
  expect(page.cursor).toBeGreaterThan(0);
  while(page.cursor!==null){
    page=await call(payload+'&cursor='+page.cursor);
    content+=page.content;
  }
  expect(JSON.parse(content)).toMatchObject({message:{content:[{type:'text',text}],stopReason:'stop'},usage:{totalTokens:12}});
  expect(content).not.toContain('chat.completion.chunk');
},15000);

it('records a rejected request with one initialization failure and no hooks or private metadata',async()=>{
  const {setup,call,request}=await service();
  const {session,sessionId}=await setup();
  const body={sessionId,agentId:'narrative',input:'  ',tag:'not-for-observers'};
  expect((await request('/agent/execute','POST',body,on)).ok).toBe(false);
  const traces=session+'/traces';
  await expect.poll(async()=>(await call(traces)).items[0]?.status).toBe('failed');
  const [info]=(await call(traces)).items;
  expect(info).toMatchObject({mode:'execute',reason:'INVALID_REQUEST',threadId:null,agentId:null,pendingNodes:0});
  const timeline=await call(traces+'/'+info.executionId);
  expect(timeline.triggered).toEqual([]);
  expect(timeline.items).toMatchObject([{kind:'initialize',status:'failed'}]);
  expect(JSON.stringify(timeline)).not.toContain(body.tag);
});

it('keeps initialization failures and chunks redacted data, without creating a business run',async()=>{
  const {setup,call,request}=await service();
  const {session,runs}=await setup();
  const input='Bearer secret-123 '+('礼🌿'.repeat(22000));
  const before=await call(runs);
  expect((await request(runs,'POST',{input,agentId:'not-real'},on)).ok).toBe(false);
  await expect.poll(async()=>(await call(session+'/traces')).items.length).toBe(1);
  const [item]=(await call(session+'/traces')).items;
  expect(item.status).toBe('failed');
  const route=session+'/traces/'+item.executionId;
  const node=(await call(route)).items[0];
  expect(node).toMatchObject({kind:'initialize',status:'failed'});
  const body=route+'/nodes/'+node.nodeId+'/payload?part=input';
  let current=await call(body),text=current.content;
  expect(current.cursor).toBeGreaterThan(0);
  while(current.cursor){current=await call(body+'&cursor='+current.cursor);text+=current.content;}
  expect(JSON.parse(text).input.input).toBe(input.replace('secret-123','***'));
  expect(await call(runs)).toEqual(before);
});

it('separates a temporary summary request from the initial request and returns only changed summaries',async()=>{
  const mock=await modelServer('unicode','ok','ok','ok','ok');
  const {call,setup}=await service(mock.url);
  const {runs,session,sessionId}=await setup(),base=session+'/traces';
  await call(runs,'POST',{agentId:'narrative',input:'饭'.repeat(640)},on);
  await expect.poll(async()=>(await call(base)).items[0]?.status).toBe('completed');
  const snapshot=await call(base);
  const changes=base+'?since='+snapshot.watermark;
  expect((await call(changes)).items).toEqual([]);
  await call('/agent/execute','POST',{input:'问'.repeat(630),agentId:'narrative',sessionId},on);
  await expect.poll(async()=>(await call(changes)).items[0]?.status).toBe('completed');
  const {items}=await call(changes);
  expect(items).toHaveLength(1);
  const path=base+'/'+items[0].executionId;
  const timeline=await call(path);
  expect(timeline.triggered).toContain('beforeCompaction');
  const compact=timeline.items.find((node:{kind:string})=>node.kind==='compact');
  const cut=await call(path+'/nodes/'+compact.nodeId+'/payload?part=result');
  expect(JSON.parse(cut.content).entryId).toBeNull();
  const phases=timeline.items.filter((node:{kind:string})=>node.kind==='model').map((node:{meta:{phase:string}})=>node.meta.phase);
  expect(phases).toContain('compaction');
  expect(phases.at(-1)).toBe('initial');
  expect(items[0].usage.totalTokens).toBe(phases.length*12);
});

it('retains the terminal notification after the initiating connection leaves, then deletes the runtime directory',async()=>{
  const mock=await modelServer('hold');
  const {setup,request,call,options,server}=await service(mock.url);
  const {session,runs}=await setup(),base=session+'/traces';
  const channel=stream(await request(runs,'POST',{agentId:'narrative',input:'go'},{...on,accept:'text/event-stream'}));
  const {runId}=await channel.until('accepted');
  await expect.poll(async()=>(await call(base)).items[0]?.status).toBe('running');
  await channel.cancel();
  await call(runs+'/'+runId+'/stop','POST',{});
  await expect.poll(async()=>(await call(base+'/'+runId)).execution.status).toBe('cancelled');
  const {triggered}=await call(base+'/'+runId);
  expect(triggered).not.toContain('runInterruptRequested');
  expect(triggered).toContain('agentFinished');
  mock.release();
  const directory=join(options.dataRoot,'.runtime','observation');
  expect(await readdir(directory)).toHaveLength(1);
  await server.close();
  expect(await readdir(directory)).toEqual([]);

  // Simulate an interrupted previous process alongside an unrelated folder.
  const stale=join(directory,'ffdfc261-47fa-4205-8041-832ac457b986');
  await mkdir(stale);
  await writeFile(join(stale,'trace.sqlite'),'old data');
  await mkdir(join(directory,'keep'));
  const fresh=await service(undefined,undefined,undefined,{dataRoot:options.dataRoot});
  expect(await readdir(directory)).toEqual(['keep']);
  expect((await fresh.call(base)).items).toEqual([]);
  expect((await fresh.call(runs)).items).toHaveLength(2);
});

it('isolates host policy failures, a failed hook and a broken observation store from the run',async()=>{
  const mock=await modelServer('ok','ok');
  let denied=false;
  const {call,request,setup,options}=await service(mock.url,async()=>!denied);
  const {runs,session}=await setup(),base=session+'/traces';
  const broken=script.replace('return {deny:true}',"throw TypeError('角色不存在 token=private-hook-value')");
  await installZip(call,await pack(manifest,broken));
  const {runId,status}=await call(runs,'POST',{agentId:'narrative',input:'test'},on);
  expect(status).toBe('completed');
  const path=base+'/'+runId;
  await expect.poll(async()=>(await call(base)).items[0]?.pendingNodes).toBe(0);
  const stop=(await call(path)).items.find((n:{meta:{name:string}})=>n.meta.name==='agentFinished');
  expect(stop.status).toBe('failed');
  const child=(await call(path+'/nodes/'+stop.nodeId)).children[0];
  expect(child.status).toBe('failed');
  expect(JSON.stringify(child)).not.toContain('角色不存在');
  const errorPath=path+'/nodes/'+child.nodeId+'/payload?part=error';
  const detail=JSON.parse((await call(errorPath)).content);
  expect(detail).toMatchObject({name:'TypeError',message:'角色不存在 token=***',stack:expect.stringContaining('entry.js')});
  const root=join(options.dataRoot,'.runtime','observation');
  const [instance]=await readdir(root);
  for(const file of await readdir(join(root,instance!))){
    expect((await readFile(join(root,instance!,file))).includes('private-hook-value')).toBe(false);
  }
  denied=true;
  expect((await request(errorPath)).status).toBe(403);
  expect((await request(base)).status).toBe(403);
  expect((await request(base+'/sources')).status).toBe(403);
  expect((await request(path)).status).toBe(403);
  const second=await service(mock.url);
  const setup2=await second.setup();
  expect(second.options.dataRoot).not.toBe(options.dataRoot);
  await rmdir(join(second.options.dataRoot,'.runtime','observation'));
  await writeFile(join(second.options.dataRoot,'.runtime','observation'),'unavailable');
  expect((await second.call(setup2.runs,'POST',{agentId:'narrative',input:'test'},on)).status).toBe('completed');
  await new Promise(resolve=>setTimeout(resolve,100));
  expect((await second.call(setup2.runs)).items).toHaveLength(2);
});

it('reports rejected requests without leaking authentication material or replaying a model call',async()=>{
  const model=await modelServer('failed');
  const {call,setup,options}=await service(model.url);
  const {session,runs}=await setup(),base=session+'/traces';
  const {runId}=await call(runs,'POST',{agentId:'narrative',input:'rejected'},on);
  await expect.poll(async()=>(await call(base)).items[0]?.status).toBe('failed');
  const path=base+'/'+runId;
  const timeline=await call(path);
  const request=timeline.items.find((node:{kind:string})=>node.kind==='model');
  expect(request.status).toBe('failed');
  expect(timeline.execution.reason).toBeTruthy();
  expect(model.requests).toHaveLength(1);
  expect(model.requests[0]?.auth).toContain('sensitive-value');
  const root=join(options.dataRoot,'.runtime','observation');
  const [instance]=await readdir(root);
  const db=await readFile(join(root,instance!,'trace.sqlite'));
  expect(db.includes('sensitive-value')).toBe(false);
});
