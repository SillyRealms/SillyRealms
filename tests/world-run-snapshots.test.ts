import {expect,it} from 'vitest';
import {textConfig} from './fixtures/model-credentials.js';
import {modelServer} from './fixtures/model-server.js';
import {service} from './fixtures/server.js';
import {choice,json,runCard} from './fixtures/world.js';
import {accepted,setup} from './fixtures/world-capabilities/index.js';

const values=(money:number)=>({stallId:'001',money,marketClosed:true,bag:{items:[{name:'番茄',count:0}]}});
const roots=(money:number)=>Object.entries(values(money)).map(([path,value])=>({path,value}));

async function session(){
  const base=await setup();
  const {library,saves,runtime,thread,state,definition}=base;
  await library.import(json(runCard()));
  definition.useWorld=false;
  definition.instructions=[];
  const {sessionId}=saves.create(choice);
  const main={sessionId,threadId:'main'},opening=thread.tip(main)!.runId;
  const run=async(threadId='main')=>(await runtime.getSessionRuntime(sessionId).run({threadId,agentId:'narrative',input:'next'},accepted)).runId;
  function save(runId:string,money:number,threadId='main'){
    const result=state.update(sessionId,{target:{scope:'run',threadId,runId},updates:roots(money)});
    expect(result.every(r=>r.success)).toBe(true);
  }
  return {...base,sessionId,main,opening,run,save};
}

it('reads the actual world snapshot and version across gaps, retries and tail deletion without creating rows',async()=>{
  const {sessionId,main,opening,run,save,state,thread,events,runtime}=await session();
  const latest=()=>state.latestRunSnapshot(sessionId);
  const previous=(runId:string)=>state.previousRunSnapshot(sessionId,{runId});
  const stored=(runId:string)=>thread.runData(main,runId,'world').get('state');
  thread.runData(main,opening,'plugin.example').set('state',{values:values(999)});
  expect(latest()).toBeNull();
  expect(previous(opening)).toBeNull();
  expect(stored(opening)).toBeNull();
  save(opening,500);
  const first={threadId:'main',runId:opening,version:1,values:values(500)};
  expect(latest()).toEqual(first);
  expect(previous(opening)).toBeNull();
  const gap=await run(),changed=await run();
  save(changed,400);
  save(changed,350);
  save(changed,350);
  const tail=await run(),count=events.length;
  const second={threadId:'main',runId:changed,version:2,values:values(350)};
  expect(latest()).toEqual(second);
  expect(previous(tail)).toEqual(second);
  expect(previous(changed)).toEqual(first);
  expect(previous(gap)).toEqual(first);
  expect(stored(gap)).toBeNull();
  expect(stored(tail)).toBeNull();
  expect(events).toHaveLength(count);
  runtime.deleteTail(sessionId,'main',tail);
  expect(latest()).toEqual(second);
  runtime.deleteTail(sessionId,'main',changed);
  expect(latest()).toEqual(first);
  expect(()=>previous(changed)).toThrow();
  expect(previous(await run())).toEqual(first);
});

it('validates the selected snapshot without reading the excluded run or skipping an invalid row',async()=>{
  const {sessionId,main,opening,run,save,state,thread}=await session();
  save(opening,500);
  const invalid=await run(),tail=await run();
  thread.runData(main,invalid,'world').set('state',{values:{money:0}});
  expect(state.previousRunSnapshot(sessionId,{runId:invalid})).toEqual({threadId:'main',runId:opening,version:1,values:values(500)});
  expect(()=>state.latestRunSnapshot(sessionId)).toThrow('STATE_SCHEMA_MISMATCH');
  expect(()=>state.previousRunSnapshot(sessionId,{runId:tail})).toThrow('STATE_SCHEMA_MISMATCH');
});

it('checks the requested run and the read window against the selected session and thread',async()=>{
  const {state,sessionId,saves,opening,run,save,runtime}=await session();
  const other=saves.create(choice);
  save(opening,500);
  const gap=await run(),later=await run();
  save(later,400);
  const window={threadId:'main',throughRunId:gap};
  const empty={threadId:'main',throughRunId:null};
  const first={threadId:'main',runId:opening,version:1,values:values(500)};
  expect(state.latestRunSnapshot(sessionId,{},empty)).toBeNull();
  expect(()=>state.previousRunSnapshot(sessionId,{runId:opening},empty)).toThrow();
  expect(state.latestRunSnapshot(sessionId,{},window)).toEqual(first);
  expect(state.previousRunSnapshot(sessionId,{runId:gap},window)).toEqual(first);
  expect(()=>state.previousRunSnapshot(sessionId,{runId:later},window)).toThrow();
  expect(state.latestRunSnapshot(other.sessionId)).toBeNull();
  expect(()=>state.previousRunSnapshot(other.sessionId,{runId:later})).toThrow();
  expect(()=>state.latestRunSnapshot(other.sessionId,{},window)).toThrow();

  runtime.createThread(sessionId,'side');
  const side={threadId:'side'};
  expect(state.latestRunSnapshot(sessionId,side)).toBeNull();
  const sideRun=await run('side');
  save(sideRun,80,'side');
  const next=await run('side'),bound={...side,throughRunId:next};
  const saved={...side,runId:sideRun,version:1,values:values(80)};
  expect(state.latestRunSnapshot(sessionId,side)).toEqual(saved);
  expect(state.latestRunSnapshot(sessionId,{},bound)).toEqual(saved);
  expect(state.previousRunSnapshot(sessionId,{runId:next},bound)).toEqual(saved);
  expect(()=>state.previousRunSnapshot(sessionId,{runId:next})).toThrow();
  expect(()=>state.previousRunSnapshot(sessionId,{...side,runId:later})).toThrow();
  expect(()=>state.latestRunSnapshot(sessionId,side,window)).toThrow();
  expect(()=>state.previousRunSnapshot(sessionId,{...side,runId:next},window)).toThrow();
  expect(()=>state.latestRunSnapshot(sessionId,{},{...side,throughRunId:later})).toThrow();
});

it('exposes both snapshot reads over HTTP with strict options and per-session authorization',async()=>{
  const model=await modelServer('ok');
  const denied=new Set<string>();
  const {request,call}=await service(model.url,async id=>!denied.has(id));
  await call('/api-model-configs','POST',textConfig);
  await call('/worlds/import','POST',runCard());
  const {sessionId}=await call('/world-sessions','POST',choice);
  const session='/sessions/'+sessionId,runs=session+'/threads/main/runs',state=session+'/world/state/';
  const latest=state+'latestRunSnapshot',previous=state+'previousRunSnapshot';
  const opening=(await call(runs)).items[0].id;
  expect(await call(latest,'POST',{})).toBeNull();
  expect(await call(previous,'POST',{runId:opening})).toBeNull();
  await call(state+'update','POST',{target:{scope:'run',runId:opening},updates:roots(500)});
  const {runId}=await call(runs,'POST',{agentId:'narrative',input:'next'});
  await call(state+'update','POST',{target:{scope:'run',runId},updates:[{path:'money',value:450}]});
  expect(await call(latest,'POST',{threadId:'main'})).toEqual({threadId:'main',runId,version:1,values:values(450)});
  expect(await call(previous,'POST',{runId})).toEqual({threadId:'main',runId:opening,version:1,values:values(500)});
  for(const invalid of [{runId},{threadId:''},{namespace:'world'},{throughRunId:opening}])
    expect((await request(latest,'POST',invalid)).status).toBe(400);
  for(const invalid of [{},{runId:''},{runId:7},{runId,sessionId},{runId,threadId:null}])
    expect((await request(previous,'POST',invalid)).status).toBe(400);
  expect((await request(previous,'POST',{runId:'missing'})).status).toBe(404);
  denied.add(sessionId);
  expect((await request(latest,'POST',{})).status).toBe(403);
  expect((await request(previous,'POST',{runId})).status).toBe(403);
});
