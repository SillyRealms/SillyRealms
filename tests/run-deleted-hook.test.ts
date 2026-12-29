import {it,expect,vi} from 'vitest';
import {mounted,installAndEnable,pack,quest,peer} from './fixtures/plugins/index.js';
import {observer,input} from './fixtures/session-sources.js';

async function setup(){
  const env=await mounted();
  Object.assign(env.definition,{plugins:[],instructions:[]});
  return env;
}
const bundle=(id:string,body:string,extra=false,version='1.0.0')=>pack({id,name:id,specVersion:'0.2',version,
  runtime:{entry:'quickjs',path:'runtime/main.js',hooks:extra?['Stop','run.deleted']:['run.deleted']}},
  '({hooks:{'+(extra?'Stop(){},':'')+'async "run.deleted"(input,ctx){'+body+'}}})');
const record=`
  if(!Object.isFrozen(input)||ctx.sessionId!==input.sessionId||
    Object.keys(ctx).sort().join()!=='pluginData,sessionId,signal')throw Error()
  const key={scope:'index',scopeId:input.sessionId,key:input.deletedRunId}
  await ctx.pluginData.delete(key)
  await ctx.pluginData.set({...key,scope:'events',value:input})
`;
it('delivers globally to enabled instances with only private data, independently of preset selection and thread',async()=>{
  const {plugins,runtime,open,requests,events,services}=await setup();
  await expect(plugins.install(await pack({id:quest,name:quest,specVersion:'0.2',version:'1.0.0',
    runtime:{entry:'quickjs',path:'runtime/main.js',hooks:['run.deleted']}},'({hooks:{Stop(){}}})'))).rejects.toThrow();
  await installAndEnable(plugins,await bundle(quest,record));
  await installAndEnable(plugins,await bundle(peer,'throw Error("private")',true));
  expect(plugins.extension(quest)?.hooks).toEqual(['run.deleted']);
  expect(plugins.list().map(p=>[p.id,p.hooks])).toEqual([[peer,['Stop','run.deleted']],[quest,['run.deleted']]]);
  const threadId='private/test';
  runtime.createThread('s',threadId);
  const {runId}=await open().run({...input,threadId},observer);
  const index={scope:'index',scopeId:'s',key:runId},notice={...index,scope:'events'};
  for(const id of [quest,peer])await plugins.data(id).set({...index,value:'private'});
  const keep={...index,key:'another'};
  await plugins.data(quest).set({...keep,value:'retained'});
  services.requireAvailable=()=>{throw Error('PRESET_MISSING');};
  const receipt=runtime.deleteTail('s',threadId,runId);
  expect(runtime.busy()).toBe(true);
  expect(events.filter(e=>e.name==='run.deleted').map(e=>e.data)).toEqual([receipt]);
  await expect.poll(()=>runtime.busy()).toBe(false);
  expect(await plugins.data(quest).get(notice)).toMatchObject({version:1,value:receipt});
  expect(await plugins.data(quest).get(index)).toBeNull();
  expect(await plugins.data(quest).get(keep)).toMatchObject({value:'retained'});
  expect(await plugins.data(peer).get(index)).toMatchObject({value:'private'});
  expect(requests).toHaveLength(1);
  runtime.removeThread('s',threadId);
  expect(runtime.busy()).toBe(false);
});
it('keeps private data when disabled, never backfills and protects pending work on replacement',async()=>{
  const {plugins,runtime,open,thread,target}=await setup();
  const first=await installAndEnable(plugins,await bundle(quest,record));
  const {runId}=await open().run(input,observer);
  const addr={scope:'index',scopeId:'s',key:runId};
  const old=await plugins.data(quest).set({...addr,value:'index'});
  const rows=thread.runData(target,runId,'plugin/'+quest);
  rows.set('x',1);
  await plugins.enabled(quest,false);
  runtime.deleteTail('s','main',runId);
  expect(runtime.busy()).toBe(false);
  expect(()=>rows.set('x',2)).toThrow();
  await plugins.enabled(quest,true);
  const next=await open().run(input,observer);
  expect(await plugins.data(quest).get(addr)).toEqual(old);
  const receipt=runtime.deleteTail('s','main',next.runId);
  await expect(plugins.uninstall(quest,first.installationRevision!,true)).rejects.toThrow('PLUGIN_IN_USE');
  await installAndEnable(plugins,await bundle(quest,'throw Error()',false,'1.0.1'));
  await expect.poll(()=>runtime.busy()).toBe(false);
  expect(await plugins.data(quest).get({scope:'events',scopeId:'s',key:next.runId})).toMatchObject({value:receipt,version:1});
  expect(await plugins.data(quest).get({...addr,scope:'events'})).toBeNull();
});
it('tracks the exact retired instance until release, allows a new run and cancels on shutdown',async()=>{
  const {runtime,open,services}=await setup();
  const first=await open().run(input,observer);
  const seen:string[]=[];
  let release!:()=>void;
  const gate=new Promise<void>(resolve=>{release=resolve;});
  runtime.register(quest,{async deleted(data){
    seen.push(data.deletedRunId);
    await gate;
  }});
  services.publish=name=>{if(name==='run.deleted')throw Error('delivery');};
  runtime.deleteTail('s','main',first.runId);
  expect(seen).toEqual([]);
  expect(runtime.busy()).toBe(true);
  expect(runtime.extensionInUse(quest)).toBe(true);
  let stopped=false;
  const off=runtime.prepareRegistration(quest,{deleted(data,signal){
    seen.push(data.deletedRunId);
    return new Promise<void>(resolve=>signal.addEventListener('abort',()=>{stopped=true;resolve();}));
  }},true)();
  const second=await open().run(input,observer);
  await expect.poll(()=>seen).toEqual([first.runId]);
  expect(runtime.extensionInUse(quest)).toBe(true);
  release();
  await expect.poll(()=>runtime.busy()).toBe(false);
  runtime.deleteTail('s','main',second.runId);
  const retired=off();
  await expect.poll(()=>seen).toEqual([first.runId,second.runId]);
  expect(runtime.extensionInUse(quest)).toBe(true);
  await runtime.close();
  await retired;
  expect(stopped).toBe(true);
  expect(runtime.busy()).toBe(false);
  expect(runtime.extensionInUse(quest)).toBe(false);
});
it('isolates saturation and errors and releases the pending set at the deadline',async()=>{
  const {runtime,open}=await setup();
  for(let i=0;i<17;i++)await open().run(input,observer);
  const log=vi.spyOn(console,'error').mockImplementation(()=>{});
  const slow=vi.fn((_:unknown,signal:AbortSignal)=>new Promise<void>(resolve=>signal.addEventListener('abort',()=>resolve())));
  runtime.register(quest,{deleted:slow});
  vi.useFakeTimers({toFake:['setTimeout','clearTimeout']});
  try{
    for(let i=0;i<17;i++)runtime.deleteTail('s','main');
    expect(log).toHaveBeenCalledWith({code:'HOOK_UNAVAILABLE',id:quest,name:'run.deleted'});
    await new Promise<void>(resolve=>setImmediate(resolve));
    expect(slow).toHaveBeenCalledTimes(16);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(runtime.busy()).toBe(false);
  }finally{vi.useRealTimers();log.mockRestore();}
});

it('prevents late completion writes from reviving deleted run data or a conditionally updated private row',async()=>{
  const {runtime,open,definition,plugins,services}=await setup();
  definition.plugins=[quest];
  let resume!:()=>void,waiting=false;
  const gate=new Promise<void>(resolve=>{resume=resolve;});
  const bind=services.bindText;
  services.bindText=async(...args)=>{
    const model=await bind(...args);
    return {...model,async request(req){
      if(req.phase==='direct'){waiting=true;await gate;}
      return model.request(req);
    }};
  };
  await installAndEnable(plugins,await pack({id:quest,name:quest,specVersion:'0.2',version:'1.0.0',
    runtime:{entry:'quickjs',path:'runtime/main.js',hooks:['run.completed','run.deleted']}},
    `({hooks:{
      async 'run.completed'(input,ctx){
        const key={scope:'index',scopeId:input.sessionId,key:input.runId}
        const {id,version}=await ctx.pluginData.set({...key,value:'pending'})
        await ctx.runData.set({key:'state',value:1})
        try{await ctx.agent.complete({instruction:'wait'})}catch{}
        let blocked=0
        try{await ctx.runData.set({key:'state',value:2})}catch{blocked++}
        try{await ctx.pluginData.set({...key,value:'late',ifMatch:{id,version}})}catch{blocked++}
        await ctx.pluginData.set({...key,scope:'result',value:blocked})
      },
      async 'run.deleted'(input,ctx){${record}}
    }})`));
  const {runId}=await open().run(input,observer);
  const key={scope:'index',scopeId:'s',key:runId};
  try{
    await expect.poll(()=>waiting).toBe(true);
    runtime.deleteTail('s','main',runId);
    await expect.poll(()=>plugins.data(quest).get(key)).toBeNull();
  }finally{resume();}
  await expect.poll(()=>runtime.busy()).toBe(false);
  expect(await plugins.data(quest).get({...key,scope:'result'})).toMatchObject({value:2});
  expect(await plugins.data(quest).get(key)).toBeNull();
});

it('uses the current delete subscription only, persisting the choice across reactivation and upgrades',async()=>{
  const {plugins,runtime,open}=await setup();
  const first=await installAndEnable(plugins,await bundle(quest,record,true));
  const change={kind:'hooks',name:'run.deleted',enabled:false,installationRevision:first.installationRevision};
  const disabled=await plugins.capability(quest,change);
  expect(disabled.instanceId).toBe(first.instanceId);
  expect(disabled.capabilities).toEqual([{kind:'hooks',name:'Stop',enabled:true},{kind:'hooks',name:'run.deleted',enabled:false}]);
  await plugins.enabled(quest,false);
  expect((await plugins.enabled(quest,true)).capabilities).toEqual(disabled.capabilities);
  const next=await plugins.install(await bundle(quest,record,true,'1.0.1'));
  expect(next.capabilities).toEqual(disabled.capabilities);
  await expect(plugins.capability(quest,change)).rejects.toThrow('PLUGIN_INSTALL_CONFLICT');
  const {runId}=await open().run(input,observer);
  runtime.deleteTail('s','main',runId);
  await expect.poll(()=>runtime.busy()).toBe(false);
  expect(await plugins.data(quest).get({scope:'events',scopeId:'s',key:runId})).toBeNull();
  const again=await open().run(input,observer);
  await plugins.capability(quest,{...change,installationRevision:next.installationRevision,enabled:true});
  runtime.deleteTail('s','main',again.runId);
  await expect.poll(()=>runtime.busy()).toBe(false);
  expect(await plugins.data(quest).get({scope:'events',scopeId:'s',key:again.runId})).toMatchObject({version:1});
});
