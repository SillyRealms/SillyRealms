import {it,expect,onTestFinished} from 'vitest';
import {createPlugins,createPluginRuntime,pluginSchema} from '@sillyrealms/server/testing';
import {choice,json,runCard} from './fixtures/world.js';
import {setup,accepted,system} from './fixtures/world-capabilities/index.js';
import {completedPack,installAndEnable,quest,peer} from './fixtures/plugins/index.js';

it('upserts complete snapshots only at authorized entries and restores sparse history',async()=>{
  const {library,saves,runtime,thread,state,events,definition,store}=await setup();
  await library.import(json(runCard()));
  definition.instructions=[];
  const {sessionId}=saves.create(choice),other=saves.create(choice);
  const t={sessionId,threadId:'main'},rt=runtime.getSessionRuntime(sessionId);
  const run=async()=>(await rt.run({agentId:'narrative',input:'next'},accepted)).runId;
  const opening=thread.tip(t)!.runId;
  const a=await run(),b=await run(),c=await run(),d=await run();
  const target={scope:'run'};
  const read=(runId?:string)=>state.query(sessionId,{target:{...target,runId},paths:['money']})[0]!.value;
  const write=(runId:string,value:number)=>state.update(sessionId,{target:{...target,runId},updates:[{path:'money',value}]});
  expect(read()).toBe(500);
  expect(()=>state.update(sessionId,{target,updates:[{path:'money',value:1}]})).toThrow();
  expect(()=>store.transaction(()=>{write(a,345);throw Error('rollback');})).toThrow('rollback');
  expect(thread.runData(t,a,'world').get('state')).toBeNull();
  expect(read()).toBe(500);
  write(b,400);write(d,300);
  expect([read(opening),read(a),read(b),read(c),read()]).toEqual([500,500,400,400,300]);
  const before=events.length;
  expect(write(b,400)[0]?.success).toBe(true);
  expect(events).toHaveLength(before);
  expect(thread.runData(t,b,'world').get('state')?.version).toBe(1);
  expect(state.update(sessionId,{target:{...target,runId:b},updates:[
    {path:'money',value:12},{path:'bag.items[9].count',value:2},
  ]}).map(x=>x.success)).toEqual([false,false]);
  expect(write(b,-1)[0]?.success).toBe(false);
  const invalid={path:'bag',value:JSON.parse('{"__proto__":0}')};
  expect(state.update(sessionId,{target:{...target,runId:b},updates:[invalid]})[0]?.success).toBe(false);
  expect(read(c)).toBe(400);
  store.transaction(()=>{write(b,450);expect(events).toHaveLength(before);});
  expect(events.at(-1)).toMatchObject({name:'state.changed',data:{sessionId,threadId:'main',runId:b,scope:'run',path:'money',value:450}});
  expect([read(c),read()]).toEqual([450,300]);
  expect(()=>state.query(other.sessionId,{target:{...target,runId:b}})).toThrow();
  expect(()=>state.query(sessionId,{target:{...target,runId:d}},{threadId:'main',throughRunId:c})).toThrow();
  expect(()=>state.update(sessionId,{target:{...target,runId:b,namespace:'other'},updates:[]})).toThrow();
  runtime.createThread(sessionId,'side');
  const side={...target,threadId:'side'};
  expect(state.query(sessionId,{target:side})).toEqual([]);
  expect(()=>state.update(sessionId,{target:{...side,runId:b},updates:[{path:'money',value:1}]})).toThrow();
  const extra=await rt.run({threadId:'side',agentId:'narrative',input:'side'},accepted);
  const sideRun={...side,runId:extra.runId};
  expect(state.update(sessionId,{target:sideRun,updates:[{path:'money',value:88}]})[0]?.success).toBe(false);
  const roots=state.query(sessionId,{target:{...target,runId:opening}});
  expect(state.update(sessionId,{target:sideRun,updates:roots}).every(r=>r.success)).toBe(true);
  expect(state.query(sessionId,{target:side,paths:['money']})).toEqual([{path:'money',value:500}]);
  expect(read()).toBe(300);
  runtime.deleteTail(sessionId,'main',d);
  expect(read()).toBe(450);
  expect(()=>write(d,1)).toThrow();
  expect(()=>read(d)).toThrow();
  expect(read(await run())).toBe(450);
  expect(state.query(other.sessionId,{target,paths:['money']})).toEqual([{path:'money',value:500}]);
});

it('shares World values across real QuickJS plugins and EJS while keeping private rows isolated',async()=>{
  const {db,root,runtime,definition,library,saves,requests,thread,state,read}=await setup();
  db.exec(pluginSchema);
  const plugins=createPlugins(db,root,createPluginRuntime(runtime,()=>{}),{});
  onTestFinished(async()=>{await runtime.close();await plugins.close();});
  const card=runCard();
  Object.assign(card.data,{lorebook:[{id:'note',enabled:false,prompt:'<%- state.run.money %>'}],
    resources:[{type:'test',prompt:'group',items:[{id:'item',asset:'https://example.org/p.png',prompt:'item',metadata:{nested:[false,null,0]}}]}]});
  await library.import(json(card));
  const {sessionId}=saves.create(choice),rt=runtime.getSessionRuntime(sessionId);
  const target={scope:'run'},t={sessionId,threadId:'main'};
  definition.useWorld=false;
  definition.instructions=[];
  await installAndEnable(plugins,await completedPack(quest,`
    if(ctx.execution.mode!=='run'||param.status!=='completed')return;
    const result=await ctx.state.update({scope:'run',runId:ctx.execution.runId},[{path:'money',value:400}]);
    await ctx.runData.set({key:'state',value:{result,world:ctx.world,frozen:Object.isFrozen(ctx.world.state.run)}});
  `));
  const run=async()=>(await rt.run({agentId:'narrative',input:'next'},accepted)).runId;
  const a=await run();
  const row=(id:string,runId:string)=>thread.runData(t,runId,'plugin/'+id).get('state')?.value;
  await expect.poll(()=>row(quest,a)).toMatchObject({result:[{success:true}],world:read.display(sessionId),frozen:true});
  await plugins.enabled(quest,false);
  await installAndEnable(plugins,await completedPack(peer,`
    if(ctx.execution.mode!=='run'||param.status!=='completed')return;
    let blocked=false;
    try{await ctx.state.update({scope:'run',runId:${JSON.stringify(a)}},[{path:'money',value:1}]);}
    catch{blocked=true;}
    if(!blocked)throw Error('wrong write target');
    const values=await ctx.state.query({scope:'run'},['money','bag.items[0].count']);
    const hidden=await ctx.runData.get({key:'state',runId:${JSON.stringify(a)}});
    await ctx.state.update({scope:'run',runId:ctx.execution.runId},[{path:'bag.items[0].count',value:12}]);
    await ctx.runData.set({key:'state',value:{values,hidden}});
  `));
  const b=await run();
  await expect.poll(()=>row(peer,b)).toEqual({values:[{path:'money',value:400},{path:'bag.items[0].count',value:0}],hidden:null});
  expect(state.query(sessionId,{target,paths:['money','bag.items[0].count']}).map(r=>r.value)).toEqual([400,12]);
  definition.useWorld=true;
  definition.instructions=[{id:'all',content:'<%- JSON.stringify([world,state]) %>'}];
  await rt.execute({agentId:'narrative',input:'read'});
  const [world,actual]=JSON.parse(system(requests.at(-1)!));
  expect(world).toMatchObject(read.display(sessionId)!);
  expect(world.lorebook[0].prompt).toBe('<%- state.run.money %>');
  expect(actual).toMatchObject({global:{night:false},session:{hp:9},run:{money:400,bag:{items:[{count:12}]}}});
});

it('limits temporary and failed terminal hooks to available read scopes',async()=>{
  const {db,root,runtime,definition,library,saves,params,thread}=await setup();
  db.exec(pluginSchema);
  const plugins=createPlugins(db,root,createPluginRuntime(runtime,()=>{}),{});
  onTestFinished(async()=>{await runtime.close();await plugins.close();});
  await library.import(json(runCard()));
  const {sessionId}=saves.create(choice);
  const rt=runtime.getSessionRuntime(sessionId);
  definition.useWorld=false;
  definition.instructions=[];
  await installAndEnable(plugins,await completedPack(quest,`
    if(ctx.agent||ctx.state.update||ctx.runData?.set||ctx.runData?.delete||param.text)throw Error('write or response leaked');
    const {mode}=ctx.execution;
    const [hp]=await ctx.state.query({scope:'session'},['hp']);
    let money=null;
    try{[money]=await ctx.state.query({scope:'run'},['money'])}
    catch{if(mode!=='complete')throw Error('thread missing')}
    await ctx.pluginData.set({scope:'probe',scopeId:ctx.sessionId,key:mode,
      value:{status:param.status,hp:hp.value,money:money?.value??null,rows:!!ctx.runData}});
  `));
  const current=()=>thread.tip({sessionId,threadId:'main'});
  const before=current();
  const probe=(key:string)=>plugins.data(quest).get({scope:'probe',scopeId:sessionId,key});
  const request={agentId:'narrative',input:'inspect'};
  await rt.execute(request);
  await rt.complete({messages:[{role:'user',content:'answer'}]});
  await expect.poll(()=>probe('execute')).toMatchObject({value:{status:'completed',hp:9,money:500,rows:true}});
  await expect.poll(()=>probe('complete')).toMatchObject({value:{status:'completed',hp:9,money:null,rows:false}});
  expect(current()).toEqual(before);
  params.fail=true;
  await rt.run(request,accepted);
  await expect.poll(()=>probe('run')).toMatchObject({value:{status:'failed',hp:9,money:500,rows:true}});
});

it('binds an unselected agentFinished listener to its actual thread when threadId is omitted',async()=>{
  const {db,root,runtime,definition,library,saves,state}=await setup();
  db.exec(pluginSchema);
  const plugins=createPlugins(db,root,createPluginRuntime(runtime,()=>{}),{});
  onTestFinished(async()=>{await runtime.close();await plugins.close();});
  await library.import(json(runCard()));
  const {sessionId}=saves.create(choice);
  runtime.createThread(sessionId,'private');
  definition.useWorld=false;
  definition.instructions=[];
  await installAndEnable(plugins,await completedPack(quest,`
    if(ctx.execution.mode!=='run'||param.status!=='completed')return;
    if ((await ctx.state.query({scope:'run'})).length) throw Error('unexpected baseline');
    const updates=ctx.world.state.run.map(({id,value})=>({path:id,value:id==='money'?77:value}));
    await ctx.state.update({scope:'run',runId:ctx.execution.runId},updates);
  `));
  const rt=runtime.getSessionRuntime(sessionId);
  await rt.run({threadId:'private',agentId:'narrative',input:'side'},accepted);
  const money=(threadId:string)=>state.query(sessionId,{target:{scope:'run',threadId},paths:['money']})[0]?.value;
  await expect.poll(()=>money('private')).toBe(77);
  expect(money('main')).toBe(500);
});
