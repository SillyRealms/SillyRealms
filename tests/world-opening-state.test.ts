import {readFile} from 'node:fs/promises';
import {it,expect,vi} from 'vitest';
import {parseCard,createWorldStore,openDatabase} from '@sillyrealms/server/testing';
import {runCard,choice,card,json,world,conflict} from './fixtures/world.js';
import {setup,accepted,system} from './fixtures/world-capabilities/index.js';

const overrides={money:0,marketClosed:false,stallId:'',bag:null};
function source(run:unknown=overrides){
  const c=runCard();
  return {...c,data:{...c.data,openings:[...c.data.openings,
    {...c.data.openings[0],id:'poor',state:{run}}]}};
}
const poor={...choice,openingId:'poor'};

it('validates every opening before installation with a field-specific path',async()=>{
  const {library}=await world();
  for(const [name,bad] of Object.entries({unknown:1,'bag.items':[],money:-1,marketClosed:0,stallId:false,constructor:1,prototype:1})){
    expect(()=>parseCard(source({[name]:bad}))).toThrow('$.data.openings[1].state.run.'+name);
  }
  const unsafe=JSON.parse('{"__proto__":0}');
  expect(()=>parseCard(source(unsafe))).toThrow('$.data.openings[1].state.run.__proto__');
  expect(()=>parseCard(source({bag:unsafe}))).toThrow('$.data.openings[1].state.run.bag.__proto__');
  let deep:unknown=null;
  for(let i=0;i<33;i++)deep=[deep];
  expect(()=>parseCard(source({bag:deep}))).toThrow('$.data.openings[1].state.run.bag');
  for(const run of [null,[],false,{money:'0'},{money:10001},{'bag.items[0].count':0}]){
    await expect(library.import(json(source(run)))).rejects.toThrow('$.data.openings[1].state.run');
  }
  const plain=card();
  const parse=(state:unknown)=>parseCard({...plain,data:{...plain.data,openings:[{...plain.data.openings[0],state}]}});
  expect(()=>parse({run:{}})).not.toThrow();
  for(const state of [{},{run:{money:0}},{session:{}},{run:{},global:{}}])expect(()=>parse(state)).toThrow();
  expect(library.page().items).toEqual([]);
});

it('keeps opening overrides in the card without generating run data on creation, replacement or reopening',async()=>{
  const {library,saves,thread,read,db,root,state}=await world();
  const c=source({money:0,bag:{updated:true}});
  await library.import(json(c));
  expect(()=>saves.create({...poor,state:{run:{money:1}}} as typeof poor)).toThrow();
  const {sessionId}=saves.create(poor),t={sessionId,threadId:'main'};
  const opening=thread.tip(t)!.runId;
  expect(thread.getRun(t,opening).messages).toMatchObject([{role:'assistant',content:'Hello Player'}]);
  expect(thread.runData(t,opening,'world').get('state')).toBeNull();
  expect(state.query(sessionId,{target:{scope:'run'}})).toEqual([]);
  expect(read.display(sessionId)?.openings[1]?.state).toEqual({run:{money:0,bag:{updated:true}}});
  expect(library.details('demo').state?.run).toEqual(c.data.state.run);
  const file=json(source({...overrides,money:50}));
  const {token}=await conflict(library.import(file));
  await library.import(file,{action:'replace',token,targetId:'demo'});
  saves.update(sessionId,{title:'new'});
  expect(read.display(sessionId)?.revision).toBe(2);
  expect(read.display(sessionId)?.openings[1]?.state).toEqual({run:{...overrides,money:50}});
  const next=saves.create({...poor,expectedRevision:2});
  for(const id of [sessionId,next.sessionId])expect(state.query(id,{target:{scope:'run'}})).toEqual([]);
  db.close();
  const reopened=openDatabase({root});
  try{
    expect(createWorldStore(reopened).saves.binding(sessionId)?.openingId).toBe('poor');
    expect(reopened.prepare('SELECT count(*) AS n FROM run_data').get()?.n).toBe(0);
  }finally{reopened.close();}
});

it('writes no opening or admitted state for absent or empty run definitions',async()=>{
  const {library,saves,db,runtime}=await setup();
  for(const id of ['absent','empty']){
    const c=card(id);
    if(id==='empty')Object.assign(c.data.state,{run:[]});
    await library.import(json(c));
    const {sessionId}=saves.create({...choice,worldId:id});
    const result=await runtime.getSessionRuntime(sessionId).run({agentId:'narrative',input:'go'},accepted);
    expect(result.status).toBe('completed');
  }
  expect(db.prepare('SELECT count(*) AS n FROM run_data').get()?.n).toBe(0);
});

const updates=(money:number)=>Object.entries({...overrides,money}).map(([path,value])=>({path,value}));

it('projects only explicitly written state and never copies it into new runs',async()=>{
  const {library,saves,thread,runtime,definition,requests,store,state}=await setup();
  await library.import(json(source()));
  const {sessionId}=saves.create(poor),t={sessionId,threadId:'main'};
  const tip=thread.tip(t)!;
  const rt=runtime.getSessionRuntime(sessionId);
  const definitions=vi.spyOn(store.projection,'definitions');
  const row=(id:string)=>thread.runData(t,id,'world').get('state');
  const atAdmission=vi.fn(({runId}:{runId:string})=>row(runId));
  const run=async()=>{
    const result=await rt.run({agentId:'narrative',input:'go'},{accepted:atAdmission});
    expect(result.status).toBe('completed');
    expect(atAdmission).toHaveLastReturnedWith(null);
    expect(row(result.runId)).toBeNull();
    return result.runId;
  };
  const first=await run();
  expect(requests).toHaveLength(1);
  expect(JSON.stringify(requests[0]!.messages)).not.toContain('可支配');
  expect(definitions).not.toHaveBeenCalled();
  definition.instructions=[{id:'main',content:'saved=<%- JSON.stringify(state.run) %>'}];
  await run();
  expect(system(requests[1]!)).toContain('saved={}');
  expect(definitions).toHaveBeenCalledExactlyOnceWith('demo','run');
  const write=state.update(sessionId,{target:{scope:'run',runId:first},updates:updates(78)});
  expect(write.map(r=>r.success)).toEqual([true,true,true,true]);
  definitions.mockClear();
  await run();
  expect(system(requests[2]!)).toContain('"money":78');
  expect(system(requests[2]!)).not.toContain('可支配');
  expect(system(requests[2]!)).not.toContain('"min"');
  expect(atAdmission).toHaveBeenCalledTimes(3);
  expect(thread.history(t,{kind:'through',entryId:tip.entryId}).runData('world').page({key:'state'}).items).toEqual([]);
  expect(thread.history(t).runData('world').page({key:'state'}).items).toMatchObject([{runId:first,version:1,value:{values:{...overrides,money:78}}}]);
  runtime.createThread(sessionId,'side');
  await rt.execute({agentId:'narrative',threadId:'side',input:'hello'});
  expect(system(requests[3]!)).toContain('saved={}');
  expect(system(requests[3]!)).not.toContain('"value":');
  expect(requests.map(q=>q.phase)).toEqual(['initial','initial','initial','initial']);
  expect(definitions.mock.calls).toEqual([['demo','run'],['demo','run']]);
});

it('only reads a corrupt latest row if the template references run state',async()=>{
  const {library,saves,thread,runtime,definition,requests,state}=await setup();
  await library.import(json(source()));
  const {sessionId}=saves.create(poor),t={sessionId,threadId:'main'};
  const rt=runtime.getSessionRuntime(sessionId);
  const run=()=>rt.run({agentId:'narrative',input:'go',threadId:'main'},accepted);
  const target={scope:'run',runId:thread.tip(t)!.runId};
  expect(state.update(sessionId,{target,updates:updates(5)}).every(r=>r.success)).toBe(true);
  const first=await run();
  thread.runData(t,first.runId,'world').set('state',{values:{money:0}},0);
  definition.instructions=[{id:'main',content:'<%- state.run %>'}];
  const before=thread.tip(t);
  await expect(run()).rejects.toThrow('STATE_SCHEMA_MISMATCH');
  expect(thread.tip(t)).toEqual(before);
  expect(requests).toHaveLength(1);
  definition.useWorld=false;
  definition.instructions=[];
  const result=await run();
  expect(result.status).toBe('completed');
  expect(thread.runData(t,result.runId,'world').get('state')).toBeNull();
});

it('does not create world state for temporary calls or a cancelled run',async()=>{
  const {library,saves,thread,runtime,db}=await setup();
  await library.import(json(source()));
  const t={...saves.create(poor),threadId:'main'};
  const rt=runtime.getSessionRuntime(t.sessionId),input={agentId:'narrative',input:'go'};
  const before=thread.tip(t);
  await rt.execute(input);
  await rt.complete({messages:[{role:'user',content:'go'}]});
  expect(thread.tip(t)).toEqual(before);
  const result=await rt.run(input,{accepted({runId}){void rt.stop('main',runId);}});
  expect(result.stopReason).toBe('cancelled');
  expect(db.prepare('SELECT count(*) AS n FROM run_data').get()?.n).toBe(0);
});

it('roundtrips sparse opening overrides without leaking one save into another',async()=>{
  const c=card();
  const fields=[
    {id:'gold',type:'number',value:100,min:0,max:300,description:'金币',rules:{gold:'限定余额'}},
    {id:'energy',type:'number',value:10,description:'体力'},
  ];
  Object.assign(c.data.state,{run:fields});
  Object.assign(c.data,{openings:[...c.data.openings,{...c.data.openings[0],id:'poor',state:{run:{gold:0}}}]});
  const origin=await world(),copy=await world();
  await origin.library.import(json(c));
  const archive=await origin.library.export('demo');
  try{await copy.library.import({format:'zip',bytes:await readFile(archive.path)});}
  finally{await archive.dispose();}
  const installed=copy.library.details('demo');
  expect(installed.state?.run).toEqual(fields);
  expect(installed.openings[1]!.state).toEqual({run:{gold:0}});
  for(const options of [poor,choice,poor]){
    const t={...copy.saves.create(options),threadId:'main'};
    const target={scope:'run',runId:copy.thread.tip(t)!.runId};
    expect(copy.state.query(t.sessionId,{target})).toEqual([]);
    const updates=[{path:'gold',value:99},{path:'energy',value:11}];
    expect(copy.state.update(t.sessionId,{target,updates}).map(r=>r.success)).toEqual([true,true]);
  }
});

it('reads sparse state by run sequence across compaction, late writes, failed turns and tail deletion',async()=>{
  const {library,saves,thread,runtime,definition,requests,params,db,state}=await setup();
  await library.import(json(source()));
  const t={...saves.create(poor),threadId:'main'},other=saves.create(choice);
  const rt=runtime.getSessionRuntime(t.sessionId);
  const run=(input:string)=>rt.run({agentId:'narrative',input,threadId:'main'},accepted);
  const view=async(sessionId=t.sessionId)=>{
    await runtime.getSessionRuntime(sessionId).execute({agentId:'narrative',input:'read',threadId:'main'});
    return system(requests.at(-1)!);
  };
  definition.instructions=[{id:'main',content:"balance=<%- state.run.money ?? 'empty' %>"}];
  const first=await run('long story '.repeat(900));
  const write=(runId:string,money:number)=>{
    const results=state.update(t.sessionId,{target:{scope:'run',runId},updates:updates(money)});
    expect(results.map(r=>r.success)).toEqual([true,true,true,true]);
  };
  write(first.runId,21);
  definition.context.maxContextTokens=900;
  const second=await run('continue');
  expect(thread.history(t).reader.page({view:'full'}).items.some(e=>e.type==='compaction')).toBe(true);
  expect(system(requests.at(-1)!)).toContain('balance=21');
  definition.context.maxContextTokens=65536;
  write(second.runId,37);
  write(first.runId,25);
  params.fail=true;
  const stopped=await run('fails');
  expect(stopped.status).toBe('stopped');
  expect(thread.runData(t,stopped.runId,'world').get('state')).toBeNull();
  params.fail=false;
  thread.runData(t,stopped.runId,'world').set('different',{values:{...overrides,money:99}},0);
  expect(await view()).toContain('balance=37');
  expect(await view(other.sessionId)).toContain('balance=empty');
  thread.deleteTail(t,stopped.runId);
  thread.deleteTail(t,second.runId);
  expect(await view()).toContain('balance=25');
  thread.deleteTail(t,first.runId);
  expect(await view()).toContain('balance=empty');
  expect(db.prepare('SELECT count(*) AS n FROM run_data').get()?.n).toBe(0);
});

it('shares one run projection across instruction, character and lore, skipping previously injected bodies',async()=>{
  const {library,saves,store,runtime,definition,requests,state,thread}=await setup();
  const c=source();
  const amount="<%- state.run.money %>";
  const load={mode:'onMention',keywords:['market']};
  Object.assign(c.data.characters[1]!,{prompt:'character '+amount,load});
  Object.assign(c.data,{lorebook:[{id:'lore',prompt:'lore '+amount,load}]});
  await library.import(json(c));
  const t={...saves.create(poor),threadId:'main'};
  const target={scope:'run',runId:thread.tip(t)!.runId};
  expect(state.update(t.sessionId,{target,updates:updates(0)}).every(r=>r.success)).toBe(true);
  const rt=runtime.getSessionRuntime(t.sessionId);
  const fields=vi.spyOn(store.projection,'definitions');
  const run=()=>rt.run({agentId:'narrative',input:'market',threadId:'main'},accepted);
  definition.instructions=[{id:'main',content:'instruction '+amount}];
  expect((await run()).status).toBe('completed');
  expect(fields).toHaveBeenCalledExactlyOnceWith('demo','run');
  expect(system(requests[0]!)).toContain('instruction 0');
  expect(requests[0]?.messages.slice(-3,-1).map(m=>m.content)).toEqual([
    '<material kind="lorebook" id="lore">\n【世界书 · lore】\nlore 0\n</material>',
    '<material kind="character" id="other">\n【角色 · Other】\ncharacter 0\n</material>',
  ]);
  fields.mockClear();
  definition.instructions=[{id:'session',content:'<%- Object.keys(state.session).length %>'}];
  expect((await run()).status).toBe('completed');
  expect(fields).not.toHaveBeenCalled();
});
