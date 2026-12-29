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

it('seeds exact roots once, preserves definitions and sparse author overrides across replacements and reopening',async()=>{
  const {library,saves,thread,read,db,root}=await world();
  const c=source({money:0,bag:{updated:true}});
  await library.import(json(c));
  expect(()=>saves.create({...poor,state:{run:{money:1}}} as typeof poor)).toThrow();
  const {sessionId}=saves.create(poor),t={sessionId,threadId:'main'};
  const opening=thread.tip(t)!.runId;
  const row=()=>thread.runData(t,opening,'world').get('state');
  const first=row();
  expect(first).toMatchObject({version:1,value:{values:{money:0,marketClosed:true,stallId:'001',bag:{updated:true}}}});
  expect(first?.value).toStrictEqual({values:{money:0,marketClosed:true,stallId:'001',bag:{updated:true}}});
  expect(library.details('demo').openings[1]?.state).toEqual({run:{money:0,bag:{updated:true}}});
  expect(library.details('demo').state?.run).toEqual(c.data.state.run);
  const file=json(source({...overrides,money:50}));
  const {token}=await conflict(library.import(file));
  await library.import(file,{action:'replace',token,targetId:'demo'});
  saves.update(sessionId,{title:'new'});
  expect(read.display(sessionId)?.revision).toBe(2);
  expect(row()).toEqual(first);
  const next=saves.create({...poor,expectedRevision:2});
  const target={...next,threadId:'main'};
  expect(thread.runData(target,thread.tip(target)!.runId,'world').get('state')?.value)
    .toEqual({values:{...overrides,money:50}});
  db.close();
  const reopened=openDatabase({root});
  try{
    expect(createWorldStore(reopened).saves.binding(sessionId)?.openingId).toBe('poor');
    expect(reopened.prepare('SELECT count(*) AS n FROM run_data').get()?.n).toBe(2);
  }finally{reopened.close();}
});
it('writes no opening row for absent or empty run definitions',async()=>{
  const {library,saves,db}=await world();
  for(const id of ['absent','empty']){
    const c=card(id);
    if(id==='empty')Object.assign(c.data.state,{run:[]});
    await library.import(json(c));
    saves.create({...choice,worldId:id});
  }
  expect(db.prepare('SELECT count(*) AS n FROM run_data').get()?.n).toBe(0);
});

it('keeps state out of prompts unless requested, reads the last actual value and never auto-settles',async()=>{
  const {library,saves,thread,runtime,definition,requests,store}=await setup();
  await library.import(json(source()));
  const {sessionId}=saves.create(poor),t={sessionId,threadId:'main'};
  const tip=thread.tip(t)!;
  const rt=runtime.getSessionRuntime(sessionId);
  const run=()=>rt.run({agentId:'narrative',input:'go',threadId:'main'},accepted);
  const definitions=vi.spyOn(store.projection,'definitions');
  const first=await run();
  expect(first.status).toBe('completed');
  expect(requests).toHaveLength(1);
  expect(JSON.stringify(requests[0]!.messages)).not.toContain('可支配');
  expect(definitions).not.toHaveBeenCalled();
  expect(thread.runData(t,first.runId,'world').get('state')).toBeNull();
  definition.instructions=[{id:'main',content:'saved=<%- JSON.stringify(world.state.run) %>'}];
  await run();
  expect(system(requests[1]!)).toContain('"value":0');
  expect(system(requests[1]!)).toContain('Player可支配');
  expect(system(requests[1]!)).not.toContain('"min"');
  thread.runData(t,first.runId,'world').set('state',{values:{...overrides,money:78}},0);
  await run();
  expect(system(requests[2]!)).toContain('"value":78');
  expect(thread.history(t,{kind:'through',entryId:tip.entryId}).runData('world').page({key:'state',limit:1}).items[0]?.value)
    .toEqual({values:overrides});
  runtime.createThread(sessionId,'side');
  await rt.execute({agentId:'narrative',threadId:'side',input:'hello'});
  expect(system(requests[3]!)).toContain('Player可支配');
  expect(system(requests[3]!)).not.toContain('"value":');
  expect(requests.map(q=>q.phase)).toEqual(['initial','initial','initial','initial']);
  expect(definitions).toHaveBeenCalledTimes(3);
  expect(definitions).toHaveBeenCalledWith('demo','run');
});

it('fails before admission on a corrupt latest row and never falls back to a previous value',async()=>{
  const {library,saves,thread,runtime,definition,requests}=await setup();
  await library.import(json(source()));
  const {sessionId}=saves.create(poor),t={sessionId,threadId:'main'};
  const rt=runtime.getSessionRuntime(sessionId);
  const run=()=>rt.run({agentId:'narrative',input:'go',threadId:'main'},accepted);
  const first=await run();
  thread.runData(t,first.runId,'world').set('state',{values:{money:0}},0);
  definition.instructions=[{id:'main',content:'<%- world.state.run %>'}];
  const before=thread.tip(t);
  await expect(run()).rejects.toThrow('STATE_SCHEMA_MISMATCH');
  expect(thread.tip(t)).toEqual(before);
  expect(requests).toHaveLength(1);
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
  for(const [options,gold] of [[poor,0],[choice,100],[poor,0]] as const){
    const t={...copy.saves.create(options),threadId:'main'};
    const data=copy.thread.runData(t,copy.thread.tip(t)!.runId,'world');
    expect(data.get('state')?.value).toEqual({values:{gold,energy:10}});
    data.set('state',{values:{gold:99,energy:11}},1);
  }
});

it('reads sparse state by run sequence across compaction, late writes, failed turns and tail deletion',async()=>{
  const {library,saves,thread,runtime,definition,requests,params,db}=await setup();
  await library.import(json(source()));
  const t={...saves.create(poor),threadId:'main'},other=saves.create(choice);
  const rt=runtime.getSessionRuntime(t.sessionId);
  const run=(input:string)=>rt.run({agentId:'narrative',input,threadId:'main'},accepted);
  const view=async(sessionId=t.sessionId)=>{
    await runtime.getSessionRuntime(sessionId).execute({agentId:'narrative',input:'read',threadId:'main'});
    return system(requests.at(-1)!);
  };
  definition.instructions=[{id:'main',content:"balance=<%- world.state.run.find(f => f.id === 'money').value %>"}];
  const first=await run('long story '.repeat(900));
  const old=thread.runData(t,first.runId,'world');
  old.set('state',{values:{...overrides,money:21}},0);
  definition.context.maxContextTokens=900;
  const second=await run('continue');
  expect(thread.history(t).reader.page({view:'full'}).items.some(e=>e.type==='compaction')).toBe(true);
  expect(system(requests.at(-1)!)).toContain('balance=21');
  definition.context.maxContextTokens=65536;
  thread.runData(t,second.runId,'world').set('state',{values:{...overrides,money:37}},0);
  old.set('state',{values:{...overrides,money:25}},1);
  params.fail=true;
  const stopped=await run('fails');
  expect(stopped.status).toBe('stopped');
  params.fail=false;
  thread.runData(t,stopped.runId,'world').set('different',{values:{...overrides,money:99}},0);
  expect(await view()).toContain('balance=37');
  expect(await view(other.sessionId)).toContain('balance=500');
  thread.deleteTail(t,stopped.runId);
  thread.deleteTail(t,second.runId);
  expect(await view()).toContain('balance=25');
  thread.deleteTail(t,first.runId);
  expect(await view()).toContain('balance=0');
  expect(db.prepare('SELECT count(*) AS n FROM run_data').get()?.n).toBe(2);
});

it('shares one run projection across instruction, character and lore, skipping previously injected bodies',async()=>{
  const {library,saves,store,runtime,definition,requests}=await setup();
  const c=source();
  const amount="<%- world.state.run.find(field => field.id === 'money').value %>";
  const load={mode:'onMention',keywords:['market']};
  Object.assign(c.data.characters[1]!,{prompt:'character '+amount,load});
  Object.assign(c.data,{lorebook:{entries:[{id:'lore',prompt:'lore '+amount,load}]}});
  await library.import(json(c));
  const rt=runtime.getSessionRuntime(saves.create(poor).sessionId);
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
  definition.instructions=[{id:'session',content:'<%- world.state.session.length %>'}];
  expect((await run()).status).toBe('completed');
  expect(fields).toHaveBeenCalledExactlyOnceWith('demo','session');
});
