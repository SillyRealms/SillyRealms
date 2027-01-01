import {it,expect,onTestFinished} from 'vitest';
import {modelServer} from './fixtures/model-server.js';
import {service,stream} from './fixtures/server.js';
import {installZip,storyPack,storyId,mounted,installAndEnable,pack,manifest,script,completedPack,quest,peer} from './fixtures/plugins/index.js';
import {input,observer} from './fixtures/session-sources.js';

async function setup(){
  const env=await mounted();
  Object.assign(env.definition,{plugins:[],instructions:[]});
  onTestFinished(()=>env.runtime.close());
  return env;
}
const notify=`
  if(ctx.agent||ctx.history||'mode' in param||'executionId' in param)throw Error('unexpected context')
  const {mode,executionId,runId,sessionId}=ctx.execution
  if(mode!=='run'||param.status!=='completed'){
    if(ctx.runData?.set||ctx.state?.update||param.text!==undefined)throw Error('unauthorized')
    return
  }
  const group={scope:'completed',scopeId:sessionId}
  const addr={...group,key:runId}
  const row=await ctx.pluginData.set({...addr,value:param.userText})
  if((await ctx.pluginData.get(addr)).value!==param.userText||row.version!==1)throw Error()
  if(ctx.history||mode!=='run'||executionId!==runId||ctx.sessionId!==sessionId)throw Error();
  const saved=await ctx.runData.set({key:'x',value:[param.userText,param.text],version:0});
  for(const bad of [{event:'x',provider:'platform',data:{}},{event:'x',sessionId:'other',data:{}},{event:'a/b',data:{}}]){
    let rejected=false;
    try{await ctx.events.emit(bad)}catch{rejected=true}
    if(!rejected)throw Error();
  }
  await ctx.events.emit({event:'run.settled',data:{version:saved.version}});
`;
it('dispatches only subscribed completed sources once, independently of clients and ordinary broadcasts',async()=>{
  const {open,plugins,events,notices,target,thread,requests}=await setup();
  await installAndEnable(plugins,await completedPack(quest,notify));
  await installAndEnable(plugins,await completedPack(peer,notify+"throw Error('after commit')"));
  const rt=open();
  await rt.execute(input);
  await plugins.enabled(quest,false);
  await plugins.enabled(peer,false);
  await rt.run(input,observer);
  await plugins.enabled(quest,true);
  const a=await rt.run(input,observer);
  await plugins.enabled(peer,true);
  const b=await rt.run({agentId:'story',input:'second'},observer);
  expect(thread.active(target)).toBeNull();
  await expect.poll(()=>notices.length).toBe(3);
  expect(notices.filter(n=>n.data.runId===a.runId).map(n=>n.provider.providerId)).toEqual([quest]);
  expect(notices.filter(n=>n.data.runId===b.runId).map(n=>n.provider.providerId).sort()).toEqual([peer,quest]);
  for(const id of [quest,peer]){
    expect(await plugins.data(id).get({scope:'completed',scopeId:'s',key:b.runId})).toMatchObject({version:1,value:'second'});
    expect(thread.runData(target,b.runId,'plugin/'+id).get('x')).toMatchObject({value:['second','output'],version:1});
  }
  expect(notices.every(n=>n.data.sessionId==='s'&&n.event==='run.settled')).toBe(true);
  expect(events.filter(e=>e.name==='run.settled')).toHaveLength(3);
  expect(requests).toHaveLength(4);
});
it('isolates synchronous errors and expires callback capabilities on return',async()=>{
  const {open,runtime,services,notices}=await setup();
  const order:string[]=[];
  let late!:()=>Promise<void>,write!:()=>void;
  services.publish=name=>{
    if(['agent.started','run.settled','agent.finished'].includes(name)){order.push(name);throw Error();}
  };
  for(const id of [quest,peer]){
    runtime.register(id,{source:{id,title:id,tools:[],runDataNamespace:id},
      hooks:{agentFinished(_,ctx){
        order.push(id);
        if(id===quest)throw Error('sync');
        const data=ctx.runData;
        if(!data||!('set' in data))throw Error();
        late=()=>ctx.events!.emit({event:'late',data:{}});
        write=()=>data.set('late',1);
      }}});
  }
  expect((await open().run(input,observer)).status).toBe('completed');
  expect(order).toEqual(['agent.started','run.settled','agent.finished',quest,peer]);
  await expect(late()).rejects.toThrow('HOOK_EXPIRED');
  expect(write).toThrow();
  expect(notices).toEqual([]);
});
it('prevents writes for failed model runs and retains completed work across disable',async()=>{
  const {open,plugins,services,events,notices,thread,target}=await setup();
  await installAndEnable(plugins,await completedPack(quest,notify));
  const bind=services.bindText;
  services.bindText=async(...args)=>({...await bind(...args),async request(){throw Error('MODEL_FAILED');}});
  const stopped=await open().run(input,observer);
  expect(stopped.status).toBe('stopped');
  services.bindText=bind;
  const next=await open().run(input,observer);
  await plugins.enabled(quest,false);
  expect(events.filter(e=>e.name==='run.settled')).toMatchObject([
    {data:{runId:stopped.runId,status:'stopped',stopReason:stopped.stopReason}},
    {data:{runId:next.runId,status:'completed',stopReason:null}},
  ]);
  expect(events.filter(e=>e.name==='agent.finished')).toMatchObject([
    {data:{runId:stopped.runId,status:'failed'}},
    {data:{runId:next.runId,status:'completed'}},
  ]);
  await expect.poll(()=>notices.map(n=>n.data.runId)).toEqual([next.runId]);
  expect(thread.runData(target,stopped.runId,'plugin/'+quest).get('x')).toBeNull();
  expect(thread.runData(target,next.runId,'plugin/'+quest).get('x')).toMatchObject({version:1});
});

it('schedules a handler for a tool-only selection and does not rerun a stopped or truncated turn',async()=>{
  const {open,plugins,definition,services,notices,runtime,thread,target}=await setup();
  await installAndEnable(plugins,await pack(manifest,script.replace('agentFinished(param,ctx){','async agentFinished(param,ctx){'+notify)));
  definition.plugins=[manifest.id];
  const tool=await open().run(input,observer);
  expect(tool.status).toBe('completed');
  definition.plugins=[manifest.id];
  const bind=services.bindText;
  services.bindText=async(...args)=>{
    const model=await bind(...args);
    return {...model,async request(req){
      const response=await model.request(req);
      response.message.stopReason='length';
      return response;
    }};
  };
  const short=await open().run(input,observer);
  expect(short.stopReason).toBe('length');
  services.bindText=bind;
  const stopped=await open().run(input,{accepted({runId}){void open().stop('main',runId);}});
  expect(stopped.status).toBe('stopped');
  const last=await open().run(input,observer);
  await expect.poll(()=>notices.map(n=>n.data.runId)).toEqual([tool.runId,last.runId]);
  await runtime.close();
  for(const r of [short,stopped])expect(thread.runData(target,r.runId,'plugin/'+manifest.id).get('x')).toBeNull();
});

it('dispatches once across two pages and repeated page entry',async()=>{
  const model=await modelServer('ok','ok');
  const {setup,call,request}=await service(model.url);
  const {session,runs}=await setup();
  await installZip(call,await storyPack(notify));
  const pages=await Promise.all([1,2].map(async()=>stream(await request(session+'/events'))));
  const run=await call(runs,'POST',{input:'first',agentId:storyId});
  for(const page of pages){
    let notice;
    do{notice=await page.until('session.event');}while(notice.provider?.providerId!==quest);
    expect(notice).toMatchObject({event:'run.settled',data:{runId:run.runId,payload:{version:1}}});
    await page.cancel();
  }
  const next=stream(await request(session+'/events'));
  const b=await call(runs,'POST',{input:'second',agentId:storyId});
  let notice;
  do{notice=await next.until('session.event');}while(notice.provider?.providerId!==quest);
  expect(notice.data).toMatchObject({runId:b.runId});
  expect(model.requests).toHaveLength(2);
  await next.cancel();
});
it('keeps committed data if the plugin notification fails',async()=>{
  const {plugins,open,services,thread,target}=await setup();
  let count=0;
  services.publishProvider=()=>{count++;throw Error('SIMULATED_FAILURE');};
  await installAndEnable(plugins,await completedPack(quest,notify));
  const a=await open().run(input,observer);
  await expect.poll(()=>count).toBe(1);
  expect(thread.runData(target,a.runId,'plugin/'+quest).get('x')).toMatchObject({version:1});
});
it('isolates overlapping notifications, prevents unloading live callbacks and aborts on shutdown',async()=>{
  const {runtime,open}=await setup();
  let started=0,cleaned=0,peerRuns=0;
  const off=runtime.register(quest,{hooks:{async agentFinished(_,ctx){
    started++;
    await new Promise<void>(resolve=>ctx.signal.addEventListener('abort',()=>resolve(),{once:true}));
    cleaned++;
  }}});
  for(let i=0;i<16;i++)await open().run(input,observer);
  runtime.register(peer,{hooks:{agentFinished(){peerRuns++;}}});
  await open().run(input,observer);
  expect(peerRuns).toBe(1);
  expect(started).toBe(17);
  expect(runtime.busy()).toBe(true);
  const drained=off();
  expect(cleaned).toBe(0);
  expect(runtime.extensionInUse(quest)).toBe(true);
  await runtime.close();
  await drained;
  expect(cleaned).toBe(17);
  expect(runtime.busy()).toBe(false);
});
it('rejects reads, writes and emissions after tail removal while the callback remains active',async()=>{
  const {runtime,open,target,thread,notices}=await setup();
  let resume!:()=>void;
  const gate=new Promise<void>(resolve=>{resume=resolve;});
  const results:string[]=[];
  runtime.register(quest,{source:{id:quest,title:quest,runDataNamespace:quest,tools:[]},
    hooks:{async agentFinished(_,ctx){
      const rows=ctx.runData;
      if(!rows||!('set' in rows))throw Error();
      results.push('start');
      await gate;
      for(const work of [()=>rows.get('x'),()=>rows.page({key:'x'}),()=>rows.set('x',1),
        ()=>ctx.events!.emit({event:'late',data:{}})]){
        try{await work();}catch(error){results.push((error as Error).message);}
      }
    }}});
  await open().run(input,observer);
  await expect.poll(()=>results).toEqual(['start']);
  expect(runtime.busy()).toBe(true);
  thread.deleteTail(target);
  resume();
  await expect.poll(()=>results).toEqual(['start',...Array(4).fill('RUN_DELETED')]);
  await expect.poll(()=>runtime.busy()).toBe(false);
  expect(notices).toEqual([]);
});

it('never grants write access on settlement rollback or recovery',async()=>{
  const {plugins,open,sessions,thread,target,notices}=await setup();
  await installAndEnable(plugins,await completedPack(quest,notify));
  const touch=sessions.touch;
  sessions.touch=()=>{throw Error('SETTLE_FAILED');};
  await expect(open().run(input,observer)).rejects.toThrow('SETTLE_FAILED');
  const failed=thread.active(target)!.runId;
  sessions.touch=touch;
  expect(thread.host.recover()).toHaveLength(1);
  const success=await open().run(input,observer);
  await expect.poll(()=>notices.map(n=>n.data.runId)).toEqual([success.runId]);
  expect(thread.runData(target,failed,'plugin/'+quest).get('x')).toBeNull();
});
it('reports committed versions, a conflict and a rejected notice separately without private field values',async()=>{
  const model=await modelServer('ok');
  const {setup,call}=await service(model.url);
  const {session,runs}=await setup();
  await installZip(call,await storyPack(`
    await ctx.runData.set({key:'v',version:0,value:'private value'});
    try{await ctx.runData.set({key:'v',version:0,value:'late value'})}catch{}
    await ctx.events.emit({event:'invalid/name',data:{secret:'private notice'}});
  `));
  const result=await call(runs,'POST',{input:'go',agentId:storyId},{'X-SR-Trace':'1'});
  const base=session+'/traces';
  await expect.poll(async()=>(await call(base)).items[0]?.pendingNodes).toBe(0);
  const path=base+'/'+result.runId;
  const timeline=await call(path);
  expect(timeline.execution.status).toBe('completed');
  const hook=timeline.items.find((n:{meta:{name:string}})=>n.meta.name==='agentFinished');
  const [child]=(await call(path+'/nodes/'+hook.nodeId)).children;
  const body=async(part:string)=>(await call(path+'/nodes/'+child.nodeId+'/payload?part='+part)).content;
  const processing=await body('processing'),events=await body('events');
  expect(JSON.parse(processing)).toMatchObject({writes:[{result:'committed',version:1},{result:'VERSION_CONFLICT'}]});
  expect(JSON.parse(events)).toMatchObject({attempts:[{result:'INVALID_EVENT_NAME'}]});
  expect(processing+events).not.toMatch(/private value|late value|private notice/);
});
