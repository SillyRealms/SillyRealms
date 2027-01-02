import {expect,it,vi} from 'vitest';
import {completedPack,mounted,installAndEnable,pack,quest,peer} from './fixtures/plugins/index.js';
import {observer} from './fixtures/session-sources.js';
import {paperPreset} from './fixtures/content.js';
import {standard} from './fixtures/model-credentials.js';

async function setup(){
  const env=await mounted();
  env.services.resolve=env.presets.resolve;
  const create=(plugins:string[]=[])=>env.presets.create({...standard,plugins,context:env.definition.context}).definition.id;
  return {...env,create};
}
const notify="await ctx.events.emit({event:'done',data:{}})";
const tool=(id:string,value:string)=>pack({id,name:id,specVersion:"0.4",version:'1.0.0',
  runtime:{entry:'quickjs',path:'runtime/main.js',tools:[{name:'search',title:'Search',description:'Search'}]}},
  '({tools:{search(){return {text:'+JSON.stringify(value)+'}}}})');

it('dispatches independent hooks while keeping enabled plugins out of existing definitions',async()=>{
  const {plugins,presets,create,open,notices,requests,runtime}=await setup();
  const a=create(),b=create();
  const rt=open();
  const run=async(agentId:string,callbacks:number)=>{
    const calls=requests.length,events=notices.length;
    const threadId='sample'+calls;
    runtime.createThread('s',threadId);
    const result=await rt.run({agentId,input:'probe',threadId},observer);
    expect(result.status).toBe('completed');
    if(callbacks)await expect.poll(()=>notices.length-events).toBe(callbacks);
    expect(requests).toHaveLength(calls+1);
    expect(requests[calls]!.tools).toEqual([]);
  };
  await run(a,0);
  for(const id of [quest,peer])expect((await plugins.install(await completedPack(id,notify))).enabled).toBe(true);
  await run(a,2);
  for(const id of [quest,peer])await plugins.enabled(id,false);
  await run(a,0);
  expect(notices).toHaveLength(2);
  for(const id of [quest,peer])await plugins.enabled(id,true);
  await run(a,2);
  await run(b,2);
  await installAndEnable(plugins,await tool('alice/memory','found'));
  await run(b,2);
  const list=presets.options().items;
  for(const id of [a,b]){
    const detail=presets.details(id);
    expect(detail.definition.plugins).toEqual([]);
    expect(detail.revision).toBe(1);
    expect(list.find(p=>p.id===id)).toBeDefined();
  }
});

it('separates RunData and template inputs from context and hook participation',async()=>{
  const {create,plugins,presets,open,thread,target,requests,notices}=await setup();
  const rt=open();
  await installAndEnable(plugins,await completedPack(quest,notify,{
    variables:'async variables(_,ctx){await ctx.runData.set({key:"v",value:true});return {name:"exported"}}',
    dynamicContext:'async dynamicContext(_,ctx){await ctx.runData.set({key:"c",value:true});return [{key:"example",title:"Example",retention:"temporary",content:"injected"}]}',
  }));
  let callbacks=0;
  for(const {selected,reference} of [{selected:true,reference:true},{selected:true,reference:false},{selected:false,reference:false}]){
    const agentId=create(selected?[quest]:[]);
    if(reference)presets.update(agentId,{...presets.details(agentId).definition,
      instructions:[{id:'intro',content:'start <%- variables["demo/quest"]?.name %>'}]},{expectedRevision:1});
    const run=await rt.run({input:'probe',agentId},observer);
    expect(run.status).toBe('completed');
    const data=thread.runData(target,run.runId,'plugin/'+quest);
    expect(!!data.get('v')).toBe(reference);
    expect(!!data.get('c')).toBe(selected);
    const messages=JSON.stringify(requests.at(-1)!.messages);
    expect(messages.includes('exported')).toBe(reference);
    expect(messages.includes('injected')).toBe(selected);
    await expect.poll(()=>notices.length).toBe(++callbacks);
  }
});

it('omits an unavailable plugin interpolation without removing the reference or weakening active field checks',async()=>{
  const {create,plugins,presets,open,requests}=await setup();
  const agentId=create([quest]);
  const instructions=[{id:'intro',content:'left<%- variables["demo/quest"].name %>right'}];
  presets.update(agentId,{...presets.details(agentId).definition,instructions},{expectedRevision:1});
  const before=presets.details(agentId);
  const invoke=async(expected:string)=>{
    await open().execute({agentId,input:'test'});
    expect(requests.at(-1)!.messages[0]!.content).toBe(expected);
  };
  await invoke('leftright');
  const bundle=await completedPack(quest,'',{variables:'variables(){return {name:"middle"}}'});
  await plugins.install(bundle);
  await invoke('leftmiddleright');
  const disabled=await plugins.enabled(quest,false);
  await invoke('leftright');
  await plugins.uninstall(quest,disabled.installationRevision!,false);
  await invoke('leftright');
  await plugins.install(bundle);
  await invoke('leftmiddleright');
  expect(presets.details(agentId)).toEqual(before);
  await plugins.install(await completedPack(quest,'',{variables:'variables(){return {}}'},'1.0.1'));
  await expect(open().execute({agentId,input:'test'})).rejects.toThrow('TEMPLATE_VARIABLE_MISSING');
});

it('routes two same-name tools by exact model key and carries the original names across a global change',async()=>{
  const {plugins,services,create,open,requests,thread,target,script}=await setup();
  const owners=['alice/memory','bob/wiki'];
  for(const id of [...owners].reverse())await installAndEnable(plugins,await tool(id,'from '+id));
  const names=['search_alice_memory','search_bob_wiki'];
  const bind=services.bindText;
  services.bindText=async(...args)=>{
    const model=await bind(...args);
    return {...model,async request(query){
      const response=await model.request(query);
      if(requests.length!==1)return response;
      return {...response,message:{role:'assistant',stopReason:'toolUse',timestamp:Date.now(),
        content:names.map((name,i)=>({type:'toolCall',id:'pair'+i,name,arguments:{}}))}};
    }};
  };
  const agentId=create(owners),rt=open();
  const run=()=>rt.run({input:'call',agentId},observer);
  expect((await run()).status).toBe('completed');
  expect(requests[0]!.tools.map(t=>t.name)).toEqual(names);
  const expected=names.map((toolName,i)=>({toolName,toolCallId:'pair'+i,content:[{text:'from '+owners[i]}]}));
  expect(requests[1]!.messages.slice(-2)).toMatchObject(expected);
  const results=()=>thread.history(target).reader.page({view:'full'}).items.filter(e=>e.type==='message'&&e.role==='toolResult');
  expect(thread.runs(target).items[0]!.tools).toMatchObject(owners.map(providerId=>({toolRef:{name:'search',providerType:'plugin',providerId}})));
  await plugins.enabled(owners[0]!,false);
  expect((await run()).status).toBe('completed');
  expect(requests[2]!.tools.map(t=>t.name)).toEqual(names.slice(1));
  expect(requests[2]!.messages.filter(m=>m.role==='toolResult')).toMatchObject(expected);
  script.push('search');
  expect((await run()).status).toBe('stopped');
  expect(results()).toHaveLength(2);
});

it('pins preset, tool and all hook phases before submit, then refreshes the same session on its next call',async()=>{
  const {plugins,create,runtime,presets,services,open,requests,notices,script}=await setup();
  const a=create([quest]),b=create();
  const bundle=(label:string)=>pack({id:quest,name:quest,specVersion:"0.4",version:'1.0.0',
    runtime:{entry:'quickjs',path:'runtime/main.js',hooks:['agentStarted','runAccepted','agentFinished'],
      tools:[{name:'search',title:'Search',description:label}]}},
    '({tools:{search(){return {text:"'+label+'"}}},hooks:{'+
      ['agentStarted','runAccepted','agentFinished'].map((key,i)=>'async "'+key+'"(param,ctx){await ctx.events.emit({event:"'+label+'.phase'+i+'",data:{}})}').join(',')+'}})');
  const first=await installAndEnable(plugins,await bundle('original'));
  await runtime.patch('s',{agentId:a,expectedAgentId:'story'});
  const rt=open();
  const bind=services.bindText;
  let release!:()=>void;
  const gate=new Promise<void>(done=>{release=done;});
  services.bindText=async(...args)=>{
    const model=await bind(...args);
    return {...model,async request(q){
      const response=await model.request(q);
      await gate;
      return response;
    }};
  };
  script.push('search_demo_quest');
  const running=rt.run({agentId:a,input:'first'},observer);
  try{
    await expect.poll(()=>notices.map(n=>n.event)).toEqual(['original.phase0','original.phase1']);
    await expect.poll(()=>requests.length).toBe(1);
    await runtime.patch('s',{agentId:b,expectedAgentId:a});
    presets.update(a,{...presets.details(a).definition,plugins:[]},{expectedRevision:1});
    await plugins.enabled(quest,false);
    await installAndEnable(plugins,await bundle('updated'));
    expect((await plugins.enabled(quest,true)).instanceId).not.toBe(first.instanceId);
  }finally{release();}
  const result=await running;
  expect(result.status).toBe('completed');
  expect(requests[1]!.messages.at(-1)).toMatchObject({role:'toolResult',content:[{text:'original'}]});
  await expect.poll(()=>notices.map(n=>n.event).sort()).toEqual(['original.phase0','original.phase1','original.phase2']);
  expect((await rt.run({agentId:b,input:'next'},observer)).status).toBe('completed');
  expect(requests[2]!.tools).toEqual([]);
  expect((await rt.run({input:'explicit',agentId:a},observer)).status).toBe('completed');
  expect(requests[3]!.tools).toEqual([]);
  await expect.poll(()=>notices.slice(3).map(n=>n.event).sort()).toEqual(['updated.phase0','updated.phase0','updated.phase1','updated.phase1','updated.phase2','updated.phase2']);
  expect(notices).toHaveLength(9);
});

it('reads task metadata once and retains it through a tool continuation and completion',async()=>{
  const {create,plugins,services,script,runtime,notices,requests}=await setup();
  const agentId=create(['alice/memory']);
  await installAndEnable(plugins,await tool('alice/memory','found'));
  await installAndEnable(plugins,await completedPack(quest,notify));
  const session=vi.spyOn(services.sessions,'get'),preset=vi.spyOn(services,'resolve');
  try{
    const tasks=runtime.sessionTasks('s');
    script.push('search_alice_memory');
    const result=await tasks.run({agentId,input:'search'},observer);
    expect(result.status).toBe('completed');
    await expect.poll(()=>notices.length).toBe(1);
    expect(requests.map(q=>q.phase)).toEqual(['initial','continuation']);
    expect(session).toHaveBeenCalledTimes(1);
    expect(preset).toHaveBeenCalledTimes(1);
    await tasks.execute({agentId,input:'another'});
    expect(session).toHaveBeenCalledTimes(2);
    expect(preset).toHaveBeenCalledTimes(2);
    await expect.poll(()=>notices.length).toBe(2);
    expect(notices[1]!.data).not.toHaveProperty('runId');
  }finally{session.mockRestore();preset.mockRestore();}
});

it('rejects integer and mixed preset declarations without replacing an installed preset',async()=>{
  const {plugins,presets}=await setup();
  const fixture=(preset:object)=>pack({specVersion:'0.4',id:quest,name:'Paper',version:'1.0.0',
    agents:[{id:'paper',path:'agents/paper.json',install:true}]},'({})',{'agents/paper.json':JSON.stringify(preset)});
  await installAndEnable(plugins,await fixture(paperPreset));
  const id='plugin:'+quest+'#paper';
  const before=presets.details(id);
  expect(before.definition).toMatchObject({id,specVersion:'1.1'});
  expect(before.definition).not.toHaveProperty('version');
  const integer={version:1,id:'paper',name:'Paper',instructions:[],plugins:{},context:paperPreset.context};
  for(const input of [integer,{...integer,version:'1'},{...paperPreset,version:1},{...paperPreset,specVersion:'1.0'}]){
    await expect(plugins.install(await fixture(input))).rejects.toThrow();
    expect(presets.details(id)).toEqual(before);
  }
});
