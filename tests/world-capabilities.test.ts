import {readFile} from 'node:fs/promises';
import {expect,it,vi} from 'vitest';
import {card,choice,json,conflict} from './fixtures/world.js';
import {accepted,setup,system} from './fixtures/world-capabilities/index.js';

const raw="<%- world.user.name %> {{user.name}}";
function sample(mode:'onDemand'|'onMention'){
  return {specVersion:'1.0',data:{...card().data,characters:[
    {id:'me',name:'Player',userSelectable:true,load:{mode:'never'},prompt:'hidden'},
    {id:'visitor',name:'Visitor',load:{mode:'onDemand',description:'Visitor hint',order:-2},prompt:'Visitor profile'},
    {id:'first',name:'First',prompt:'First body'},
    {id:'early',name:'Early',prompt:'Early body',load:{order:-1}}],
    lorebook:[
      {id:'off',enabled:false,prompt:'Disabled',load:{mode:'onDemand',description:'Disabled hint'}},
      {id:'normal',title:'Normal',prompt:'always <%- world.user.name %>'},
      {id:'school',title:'S<&',prompt:mode==='onDemand'?raw:'school <%- world.user.id %> &',
        load:mode==='onDemand'?{mode,description:'A school'}:{mode,keywords:['学校']}},
    ]}};
}
async function story(){
  const env=await setup();
  const {saves,library,runtime,thread}=env;
  await library.import(json(sample('onDemand')));
  const {sessionId}=saves.create(choice);
  const rt=runtime.getSessionRuntime(sessionId);
  const target={sessionId,threadId:'main'};
  const replace=async()=>{
    const incoming=json(sample('onMention'));
    const {token}=await conflict(library.import(incoming));
    await library.import(incoming,{action:'replace',token,targetId:'demo'});
  };
  const rows=()=>thread.history(target).reader.page({view:'full'}).items;
  return {...env,rt,replace,rows,target};
}
it.each([true,false])('uses only selected world inputs with useWorld=%s',async useWorld=>{
  const {rt,requests,definition,store}=await story();
  const read=vi.spyOn(store.projection,'materials');
  const full=vi.spyOn(store.worlds,'content');
  definition.useWorld=useWorld;
  if(!useWorld)definition.instructions=[];
  await rt.execute({input:'学校',agentId:'narrative',threadId:'main'});
  expect(full).not.toHaveBeenCalled();
  expect(read.mock.calls.length>0).toBe(useWorld);
  const q=requests[0]!;
  expect(q.tools).toHaveLength(useWorld?1:0);
  const instructions=system(q);
  expect(instructions).not.toContain('Disabled');
  expect(instructions).not.toContain('hidden');
  expect(instructions).not.toContain('school me');
  if(useWorld){
    expect(instructions).toContain('always Player');
    expect(instructions.indexOf('Early body')).toBeLessThan(instructions.indexOf('First body'));
    const description=q.tools[0]!.description;
    expect(description.indexOf('Visitor hint')).toBeLessThan(description.indexOf('A school'));
  }else expect(instructions).toBe('');
});
it('keeps character-only onDemand catalogs and skips disabled books',async()=>{
  const {rt,replace,requests}=await story();
  await replace();
  await rt.run({agentId:'narrative',input:'学校'},accepted);
  expect(requests[0]!.tools).toHaveLength(1);
  expect(requests[0]!.tools[0]!.description).toContain('kind: character');
  expect(requests[0]!.tools[0]!.description).not.toContain('Disabled');
  expect(system(requests[0]!)).not.toContain('Visitor profile');
  expect(requests[0]!.messages.at(-2)?.content).toContain('school me');
});
it('delivers each requested ID once and stores only delivered items in provider data',async()=>{
  const {rt,definition,steps,requests,rows,thread,target}=await story();
  definition.instructions=[];
  steps.push(['school','normal','school'],['absent','school','visitor','off']);
  const result=await rt.run({agentId:'narrative',input:'read'},accepted);
  expect(result.stopReason).toBeNull();
  expect(system(requests[0]!)).not.toContain('Player');
  expect(JSON.stringify(requests[0]!.tools)).not.toContain(raw);
  const first=requests[1]!.messages.at(-1)!;
  expect(first).toMatchObject({role:'toolResult',toolName:'read_materials'});
  expect(first).not.toHaveProperty('details');
  expect(JSON.stringify(first.content).split(raw)).toHaveLength(2);
  const saved=rows().filter(e=>e.type==='message'&&e.role==='toolResult');
  expect(saved.map(entry=>Object.keys(entry.payload))).toEqual([['message'],['message']]);
  const results=[...thread.history(target).effective().pages].flat().filter(e=>e.type==='message'&&e.role==='toolResult');
  expect(results[0]).toHaveProperty('ext_data.provider.data',{items:[{id:'school',type:'lorebook',title:'S<&'}]});
  expect(results[1]).toHaveProperty('ext_data.provider.data',{items:[{id:'visitor',type:'character',title:'Visitor'}]});
  expect(saved[1]?.payload).toHaveProperty('message.content',[{type:'text',
    text:[JSON.stringify({id:'absent',status:'unavailable'}),'【角色 · Visitor】\nVisitor profile',
      JSON.stringify({id:'off',status:'unavailable'})].join('\n\n')}]);
});
it('skips recent IDs across runs and reloads after five intervening results',async()=>{
  const {rt,steps,thread,target,requests,runtime}=await story();
  const run=()=>rt.run({agentId:'narrative',input:'read'},accepted);
  steps.push(['school']);
  await run();
  const latest=()=>requests.at(-1)!.messages.at(-1)!.content;
  const full=latest();
  expect(JSON.stringify(full)).toContain(raw);
  runtime.createThread(target.sessionId,'other');
  steps.push(['school']);
  await rt.execute({agentId:'narrative',threadId:'other',input:'read'});
  expect(latest()).toEqual(full);
  steps.push(...Array.from({length:5},()=>['school']));
  expect((await run()).status).toBe('completed');
  expect(latest()).toEqual([{type:'text',text:''}]);
  const results=[...thread.history(target).effective().pages].flat().filter(r=>r.type==='message'&&r.role==='toolResult');
  expect(results).toHaveLength(6);
  for(const row of results.slice(1)){
    expect(row).toHaveProperty('ext_data.provider.data',{items:[]});
    expect(row).toHaveProperty('payload.message.content',[{type:'text',text:''}]);
  }
  steps.push(['school']);
  await run();
  expect(latest()).toEqual(full);
});
it('allows a fresh read if the current budget has just compacted the prior result',async()=>{
  const {rt,steps,requests,definition}=await story();
  steps.push(['school']);
  await rt.run({agentId:'narrative',input:'read'},accepted);
  await rt.run({agentId:'narrative',input:'z'.repeat(6000)},accepted);
  definition.instructions=[];
  definition.context.maxContextTokens=900;
  steps.push(['school']);
  expect((await rt.run({agentId:'narrative',input:'again'},accepted)).status).toBe('completed');
  expect(requests.some(q=>q.phase==='compaction')).toBe(true);
  expect(JSON.stringify(requests.at(-2)?.messages)).not.toContain(raw);
  expect(JSON.stringify(requests.at(-1)!.messages.at(-1)?.content)).toContain(raw);
});
it('keeps keyword injection independent of tool reads, allowing re-entry after compaction',async()=>{
  const {rt,replace,definition,steps,rows,requests,thread,target}=await story();
  steps.push(['school']);
  expect((await rt.run({agentId:'narrative',input:'first'},accepted)).status).toBe('completed');
  const selector={providerType:'world',toolName:'read_materials'} as const;
  const [loaded]=thread.contexts(target,selector).items;
  expect(loaded?.provider).toMatchObject({...selector,providerId:'demo',data:{items:[{id:'school',title:'S<&'}]}});
  expect(thread.contextDetail(target,loaded!.entryId).content).toContain(raw);
  await replace();
  await rt.run({agentId:'narrative',input:'学校'.repeat(1250)},accepted);
  expect(rows().filter(e=>e.type==='context')).toHaveLength(1);
  expect(JSON.stringify(requests.at(-1)?.messages)).toContain(raw);
  definition.instructions=[];
  definition.context.maxContextTokens=840;
  await rt.run({agentId:'narrative',input:'学校'},accepted);
  expect(rows().some(e=>e.type==='compaction')).toBe(true);
  expect(thread.contexts(target,selector).items).toEqual([]);
  expect(()=>thread.contextDetail(target,loaded!.entryId)).toThrow('RECORD_NOT_FOUND');
  expect(thread.history(target).reader.page({view:'effective'}).items.some(e=>e.type==='message'&&e.role==='toolResult')).toBe(false);
  definition.context.maxContextTokens=4096;
  await rt.run({agentId:'narrative',input:'学校'},accepted);
  const matched=rows().filter(e=>e.type==='context');
  expect(matched).toHaveLength(2);
  expect(matched[0]).toMatchObject({provider:{providerType:'world',providerId:'demo'},payload:{key:'lorebook:school',title:'S<&',detail:'学校'}});
  expect(matched[0]?.payload.message.content).toContain('S&lt;&amp;】\nschool me &amp;');
});
it('keeps admitted material after inference failure, replays without the source and isolates another Thread',async()=>{
  const {rt,replace,rows,params,definition,runtime,requests}=await story();
  await replace();
  params.fail=true;
  expect((await rt.run({agentId:'narrative',input:'学校'},accepted)).status).toBe('stopped');
  expect(rows().map(r=>r.type==='context'?r.provider:r.role)).toEqual(['assistant',{providerType:'world',providerId:'demo'},'user']);
  params.fail=false;
  runtime.createThread(rt.target.sessionId,'other');
  await rt.execute({input:'学校',agentId:'narrative',threadId:'other'});
  expect(requests.at(-1)?.messages.at(-2)?.content).toContain('school me');
  definition.useWorld=false;
  definition.instructions=[];
  await rt.run({agentId:'narrative',input:'next'},accepted);
  expect(JSON.stringify(requests.at(-1)?.messages)).toContain('school me');
  expect(rows().filter(r=>r.type==='context')).toHaveLength(1);
});
it('does not store provider data on a malformed tool request',async()=>{
  const {rt,replace,steps,rows,thread,target}=await story();
  steps.push([]);
  expect((await rt.run({agentId:'narrative',input:'read'},accepted)).status).toBe('stopped');
  const result=rows().find(e=>e.type==='message'&&e.role==='toolResult');
  expect(Object.keys(result!.payload)).toEqual(['message']);
  expect([...thread.history(target).effective().pages].flat().find(r=>r.entryId===result!.entryId)).toHaveProperty('ext_data.provider.data',null);
  await replace();
  await rt.run({agentId:'narrative',input:'学校'},accepted);
  expect(rows().some(e=>e.type==='context')).toBe(true);
});

it('filters previously admitted keyword roots before template analysis, retaining shared dependencies only once',async()=>{
  const {rt,definition,replace,store,library,runtime,requests,target}=await story();
  const weather=vi.fn(()=>({value:'sunny'})),memory=vi.fn(()=>({value:'never'}));
  for(const [id,variables] of [['sample/weather',weather],['sample/memory',memory]] as const){
    runtime.register(id,{source:{id,title:id,variableNames:['value'],variables:true,tools:[],
      bind:()=>({provider:{provider:{providerType:'plugin',providerId:id},variables}})}});
  }
  await replace();
  await rt.run({agentId:'narrative',input:'学校'},accepted);
  const c=sample('onMention');
  const shared='<%- variables["sample/weather"].value %>';
  const hidden='<%- variables["sample/memory"].value %> <%- variables["sample/missing"].value %>';
  const school=c.data.lorebook.find(row=>row.id==='school')!;
  school.prompt=shared+' '+hidden;
  c.data.lorebook.push({...school,id:'also',prompt:shared+' <%- world.openingId %>'});
  const file=json(c);
  const {token}=await conflict(library.import(file));
  await library.import(file,{action:'replace',token,targetId:'demo'});
  definition.plugins=['sample/weather','sample/memory'];
  definition.instructions=[{id:'main',content:'today '+shared}];
  const bodies=vi.spyOn(store.projection,'bodies');
  const read=()=>rt.run({agentId:'narrative',input:'学校'},accepted);
  expect((await read()).status).toBe('completed');
  expect(system(requests.at(-1)!)).toContain('today sunny');
  expect(requests.at(-1)!.messages.at(-2)?.content).toContain('sunny first');
  expect(weather).toHaveBeenCalledTimes(1);
  expect(memory).not.toHaveBeenCalled();
  expect(bodies.mock.calls.flatMap(([,items])=>items.map(item=>item.id))).toEqual(['also','visitor']);
  bodies.mockClear();
  expect((await read()).status).toBe('completed');
  expect(weather).toHaveBeenCalledTimes(2);
  expect(memory).not.toHaveBeenCalled();
  expect(bodies.mock.calls.flatMap(([,items])=>items.map(item=>item.id))).toEqual(['visitor']);
  runtime.createThread(target.sessionId,'other');
  await expect(rt.run({agentId:'narrative',input:'学校',threadId:'other'},accepted)).rejects.toThrow('PLUGIN_DEPENDENCY_REQUIRED');
});

it('returns raw world definitions without executing nested template source',async()=>{
  const {library,runtime,saves,store,requests,definition}=await setup();
  const c=card();
  Object.assign(c.data,{lorebook:[
    {id:'outer',prompt:'Hello <%- world.characters[1].prompt %>'},
    {id:'unused',prompt:'<%- variables["unused/dependency"].name %>'},
  ]});
  Object.assign(c.data.characters[1]!,{prompt:'<%- world.user.name %>'});
  Object.assign(c.data.characters[0]!,{prompt:'<%- world.state.run %>'});
  await library.import(json(c));
  const {sessionId}=saves.create(choice);
  const rt=runtime.getSessionRuntime(sessionId);
  const bodies=vi.spyOn(store.projection,'bodies'),definitions=vi.spyOn(store.projection,'definitions');
  definition.instructions=[{id:'id',content:'<%- world.openingId %>'}];
  const go=()=>rt.execute({agentId:'narrative',input:'start',threadId:'main'});
  await go();
  expect(requests[0]?.tools).toEqual([]);
  expect(system(requests[0]!)).toContain('first');
  expect(bodies.mock.calls.flatMap(([,items])=>items)).toEqual([]);
  definition.instructions=[{id:'outer',content:'<%- world.lorebook[0].prompt %>'}];
  await go();
  expect(system(requests[1]!)).toContain('Hello <%- world.characters[1].prompt %>');
  expect(bodies.mock.calls.flatMap(([,items])=>items.map(item=>item.id))).toEqual([]);
  expect(definitions).not.toHaveBeenCalled();
});

it('renders the shipped driving card with live session state and leaves raw reads intact',async()=>{
  const {library,runtime,saves,state,requests,definition}=await setup();
  const worldId='sr-world-driving-lesson';
  const bytes=await readFile('apps/server/dist/bootstrap/preinstall/worlds/'+worldId+'.zip');
  await library.import({format:'zip',bytes});
  const {sessionId}=saves.create({...choice,worldId,openingId:'harbor',userCharacterId:'brother'});
  const rt=runtime.getSessionRuntime(sessionId);
  const render=async(value:string)=>{
    const updates=[{path:'xiaohePersonality',value}];
    expect(state.update(sessionId,{target:{scope:'session'},updates})[0]?.success).toBe(true);
    await rt.execute({agentId:'narrative',input:'go'});
    return system(requests.at(-1)!);
  };
  const first=await render('careful');
  expect(first).toContain('你心里有自己的一套顺序');
  expect(first).toContain('泊入 03 号位');
  expect(first).not.toContain('你最烦哥哥');
  expect(first).not.toContain('<%');
  state.update(sessionId,{target:{scope:'session'},updates:[{path:'lesson',value:{observed:{上次所见:'已到达车位'}}}]});
  definition.instructions.push({id:'raw',content:'原文 <%- world.lorebook[3].prompt %>'});
  const second=await render('stubborn');
  expect(second).toContain('已到达车位');
  expect(second).not.toContain('你心里有自己的一套顺序');
  expect(second).toContain('你最烦哥哥');
  expect(second).toContain('原文 <% if (state.session.xiaohePersonality');
});
