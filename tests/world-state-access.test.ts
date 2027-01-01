import {it,expect,onTestFinished} from 'vitest';
import {createPlugins,createPluginRuntime,pluginSchema} from '@sillyrealms/server/testing';
import {choice,json,runCard} from './fixtures/world.js';
import {setup,accepted,system} from './fixtures/world-capabilities/index.js';
import {completedPack,installAndEnable,quest,peer} from './fixtures/plugins/index.js';

const roots=(money:number)=>runCard().data.state.run.map(({id,value})=>({path:id,value:id==='money'?money:value}));

it('writes only explicit snapshots and reads the latest saved values through each authorized run',async()=>{
  const {library,saves,runtime,thread,state,events,definition,store}=await setup();
  await library.import(json(runCard()));
  definition.useWorld=false;
  definition.instructions=[];
  const {sessionId}=saves.create(choice),other=saves.create(choice);
  const t={sessionId,threadId:'main'},rt=runtime.getSessionRuntime(sessionId);
  const run=async()=>(await rt.run({agentId:'narrative',input:'next'},accepted)).runId;
  const opening=thread.tip(t)!.runId;
  const snapshot=(runId:string)=>thread.runData(t,runId,'world').get('state');
  const target={scope:'run'};
  const read=(runId?:string)=>state.query(sessionId,{target:{...target,runId},paths:['money']})[0]!.value;
  const write=(runId:string,value:number)=>state.update(sessionId,{target:{...target,runId},updates:[{path:'money',value}]});
  expect(snapshot(opening)).toBeNull();
  expect(state.query(sessionId,{target})).toEqual([]);
  expect(write(opening,510)[0]?.success).toBe(false);
  expect(snapshot(opening)).toBeNull();
  expect(events.some(e=>e.name==='state.changed')).toBe(false);
  expect(state.update(sessionId,{target:{...target,runId:opening},updates:roots(510)}).every(r=>r.success)).toBe(true);
  const priorEvents=events.length;
  const a=await run(),b=await run();
  expect(snapshot(a)).toBeNull();
  expect(snapshot(b)).toBeNull();
  expect(events).toHaveLength(priorEvents);
  expect(read()).toBe(510);
  expect(()=>state.update(sessionId,{target,updates:[{path:'money',value:1}]})).toThrow();
  expect(()=>store.transaction(()=>{write(a,345);throw Error('rollback');})).toThrow('rollback');
  expect(snapshot(a)).toBeNull();
  expect(read()).toBe(510);
  write(b,400);
  const c=await run(),d=await run();
  expect(snapshot(c)).toBeNull();
  expect(snapshot(d)).toBeNull();
  write(d,300);
  expect([read(opening),read(a),read(b),read(c),read()]).toEqual([510,510,400,400,300]);
  const before=events.length;
  expect(write(b,400)[0]?.success).toBe(true);
  expect(events).toHaveLength(before);
  expect(snapshot(b)?.version).toBe(1);
  expect(state.update(sessionId,{target:{...target,runId:b},updates:[
    {path:'money',value:12},{path:'bag.items[9].count',value:2},
  ]}).map(x=>x.success)).toEqual([false,false]);
  expect(write(b,-1)[0]?.success).toBe(false);
  const invalid={path:'bag',value:JSON.parse('{"__proto__":0}')};
  expect(state.update(sessionId,{target:{...target,runId:b},updates:[invalid]})[0]?.success).toBe(false);
  expect(read(b)).toBe(400);
  store.transaction(()=>{write(b,450);expect(events).toHaveLength(before);});
  expect(events.at(-1)).toMatchObject({name:'state.changed',data:{sessionId,threadId:'main',runId:b,scope:'run',path:'money',value:450}});
  expect([read(b),read(c),read()]).toEqual([450,450,300]);
  expect(snapshot(c)).toBeNull();
  expect(()=>state.query(other.sessionId,{target:{...target,runId:b}})).toThrow();
  expect(()=>state.query(sessionId,{target:{...target,runId:d}},{threadId:'main',throughRunId:c})).toThrow();
  expect(()=>state.update(sessionId,{target:{...target,runId:b,namespace:'other'},updates:[]})).toThrow();
  runtime.deleteTail(sessionId,'main',d);
  expect(thread.readRunData(t,'world','state',d)).toBeNull();
  expect(read()).toBe(450);
  expect(()=>write(d,1)).toThrow();
  expect(()=>read(d)).toThrow();
  const regenerated=await run();
  expect(regenerated).not.toBe(d);
  expect(snapshot(regenerated)).toBeNull();
  expect(read(regenerated)).toBe(450);
  expect(state.query(other.sessionId,{target,paths:['money']})).toEqual([{path:'money'}]);
});

it('keeps explicit run state scoped to its thread without copying it to later runs',async()=>{
  const {library,saves,runtime,thread,state}=await setup();
  await library.import(json(runCard()));
  const {sessionId}=saves.create(choice),rt=runtime.getSessionRuntime(sessionId);
  const main={sessionId,threadId:'main'},opening=thread.tip(main)!.runId;
  const target={scope:'run'};
  expect(state.update(sessionId,{target:{...target,runId:opening},updates:roots(490)}).every(r=>r.success)).toBe(true);
  runtime.createThread(sessionId,'side');
  const side={...target,threadId:'side'};
  expect(state.query(sessionId,{target:side})).toEqual([]);
  expect(()=>state.update(sessionId,{target:{...side,runId:opening},updates:[{path:'money',value:1}]})).toThrow();
  const run=()=>rt.run({threadId:'side',agentId:'narrative',input:'side'},accepted);
  const snapshot=(runId:string)=>thread.runData({sessionId,threadId:'side'},runId,'world').get('state');
  expect(snapshot((await run()).runId)).toBeNull();
  const sideRun={...side,runId:(await run()).runId};
  expect(snapshot(sideRun.runId)).toBeNull();
  expect(state.update(sessionId,{target:sideRun,updates:[{path:'money',value:88}]})[0]?.success).toBe(false);
  expect(state.update(sessionId,{target:sideRun,updates:roots(88)}).every(r=>r.success)).toBe(true);
  const next=await run();
  expect(snapshot(next.runId)).toBeNull();
  expect(state.query(sessionId,{target:side,paths:['money']})).toEqual([{path:'money',value:88}]);
  expect(state.query(sessionId,{target,paths:['money']})).toEqual([{path:'money',value:490}]);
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
    if ((await ctx.state.query({scope:'run'})).length) throw Error('unexpected baseline');
    if (await ctx.state.latestRunSnapshot()!==null) throw Error('unexpected snapshot');
    const updates=ctx.world.state.run.map(({id,value})=>({path:id,value:id==='money'?400:value}));
    const result=await ctx.state.update({scope:'run',runId:ctx.execution.runId},updates);
    await ctx.runData.set({key:'state',value:{result,world:ctx.world,frozen:Object.isFrozen(ctx.world.state.run)}});
  `));
  const run=async()=>(await rt.run({agentId:'narrative',input:'next'},accepted)).runId;
  const a=await run();
  const row=(id:string,runId:string)=>thread.runData(t,runId,'plugin/'+id).get('state')?.value;
  await expect.poll(()=>row(quest,a)).toMatchObject({
    result:card.data.state.run.map(({id})=>({path:id,success:true})),world:read.display(sessionId),frozen:true,
  });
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
    const latest=await ctx.state.latestRunSnapshot();
    const previous=await ctx.state.previousRunSnapshot({runId:ctx.execution.runId});
    await ctx.runData.set({key:'state',value:{values,hidden,latest,previous}});
  `,{variables:`async variables(scope,ctx){
    if(ctx.state.update) throw Error('write leaked');
    const latest=await ctx.state.latestRunSnapshot({threadId:'main'});
    const previous=await ctx.state.previousRunSnapshot({runId:latest.runId});
    return {name:[latest.runId,previous.runId]};
  }`}));
  const b=await run();
  await expect.poll(()=>row(peer,b)).toMatchObject({
    values:[{path:'money',value:400},{path:'bag.items[0].count',value:0}],hidden:null,
    latest:{threadId:'main',runId:b,version:1,values:{money:400,bag:{items:[{count:12}]}}},
    previous:{threadId:'main',runId:a,version:1,values:{money:400,bag:{items:[{count:0}]}}},
  });
  expect(row(quest,b)).toBeUndefined();
  expect(state.query(sessionId,{target,paths:['money','bag.items[0].count']}).map(r=>r.value)).toEqual([400,12]);
  definition.useWorld=true;
  definition.plugins=[peer];
  definition.instructions=[{id:'all',content:'<%- JSON.stringify([world,state,variables["demo/peer"].name]) %>'}];
  await rt.execute({agentId:'narrative',input:'read'});
  const [world,actual,snapshotIds]=JSON.parse(system(requests.at(-1)!));
  expect(snapshotIds).toEqual([b,a]);
  expect(world).toMatchObject(read.display(sessionId)!);
  expect(world.lorebook[0].prompt).toBe('<%- state.run.money %>');
  expect(actual).toMatchObject({global:{night:false},session:{hp:9},run:{money:400,bag:{items:[{count:12}]}}});
});

it('limits temporary and failed terminal hooks to available read scopes',async()=>{
  const {db,root,runtime,definition,library,saves,params,thread,state}=await setup();
  db.exec(pluginSchema);
  const plugins=createPlugins(db,root,createPluginRuntime(runtime,()=>{}),{});
  onTestFinished(async()=>{await runtime.close();await plugins.close();});
  await library.import(json(runCard()));
  const {sessionId}=saves.create(choice);
  const rt=runtime.getSessionRuntime(sessionId);
  definition.useWorld=false;
  definition.instructions=[];
  const current=()=>thread.tip({sessionId,threadId:'main'});
  const before=current()!;
  await installAndEnable(plugins,await completedPack(quest,`
    if(ctx.agent||ctx.state.update||ctx.runData?.set||ctx.runData?.delete||param.text)throw Error('write or response leaked');
    const {mode}=ctx.execution;
    const [hp]=await ctx.state.query({scope:'session'},['hp']);
    let money=null;
    try{[money]=await ctx.state.query({scope:'run'},['money'])}
    catch{if(mode!=='complete')throw Error('thread missing')}
    const snapshots=await Promise.allSettled([
      ctx.state.latestRunSnapshot({threadId:'main'}),
      ctx.state.previousRunSnapshot({threadId:'main',runId:${JSON.stringify(before.runId)}}),
    ]);
    if(mode==='complete'){
      if(snapshots.some(s=>s.status!=='rejected')) throw Error('thread leaked');
    }else if(snapshots[0].value?.values.money!==475||snapshots[1].value!==null) throw Error('bad snapshots');
    await ctx.pluginData.set({scope:'probe',scopeId:ctx.sessionId,key:mode,
      value:{status:param.status,hp:hp.value,money:money?.value??null,rows:!!ctx.runData}});
  `));
  expect(state.update(sessionId,{target:{scope:'run',runId:before.runId},updates:roots(475)}).every(r=>r.success)).toBe(true);
  const probe=(key:string)=>plugins.data(quest).get({scope:'probe',scopeId:sessionId,key});
  const request={agentId:'narrative',input:'inspect'};
  await rt.execute(request);
  await rt.complete({messages:[{role:'user',content:'answer'}]});
  await expect.poll(()=>probe('execute')).toMatchObject({value:{status:'completed',hp:9,money:475,rows:true}});
  await expect.poll(()=>probe('complete')).toMatchObject({value:{status:'completed',hp:9,money:null,rows:false}});
  expect(current()).toEqual(before);
  params.fail=true;
  await rt.run(request,accepted);
  await expect.poll(()=>probe('run')).toMatchObject({value:{status:'failed',hp:9,money:475,rows:true}});
});

it('binds an unselected agentFinished listener to its actual thread when threadId is omitted',async()=>{
  const {db,root,runtime,definition,library,saves,state,thread}=await setup();
  db.exec(pluginSchema);
  const plugins=createPlugins(db,root,createPluginRuntime(runtime,()=>{}),{});
  onTestFinished(async()=>{await runtime.close();await plugins.close();});
  await library.import(json(runCard()));
  const {sessionId}=saves.create(choice);
  const opening=thread.tip({sessionId,threadId:'main'})!.runId;
  expect(state.update(sessionId,{target:{scope:'run',runId:opening},updates:roots(420)}).every(r=>r.success)).toBe(true);
  runtime.createThread(sessionId,'private');
  definition.useWorld=false;
  definition.instructions=[];
  await installAndEnable(plugins,await completedPack(quest,`
    if(ctx.execution.mode!=='run'||param.status!=='completed')return;
    if ((await ctx.state.query({scope:'run'})).length) throw Error('unexpected baseline');
    if(await ctx.state.latestRunSnapshot()!==null)throw Error('wrong read thread');
    const other=await Promise.allSettled([
      ctx.state.latestRunSnapshot({threadId:'main'}),
      ctx.state.previousRunSnapshot({threadId:'main',runId:${JSON.stringify(opening)}}),
    ]);
    if(other.some(s=>s.status!=='rejected'))throw Error('other thread leaked');
    const updates=ctx.world.state.run.map(({id,value})=>({path:id,value:id==='money'?77:value}));
    await ctx.state.update({scope:'run',runId:ctx.execution.runId},updates);
  `));
  const rt=runtime.getSessionRuntime(sessionId);
  await rt.run({threadId:'private',agentId:'narrative',input:'side'},accepted);
  const money=(threadId:string)=>state.query(sessionId,{target:{scope:'run',threadId},paths:['money']})[0]?.value;
  await expect.poll(()=>money('private')).toBe(77);
  expect(money('main')).toBe(420);
});
