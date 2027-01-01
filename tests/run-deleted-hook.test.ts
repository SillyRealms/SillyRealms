import {it,expect,vi} from 'vitest';
import {mounted,installAndEnable,pack,quest,peer} from './fixtures/plugins/index.js';
import {observer,input} from './fixtures/session-sources.js';

async function setup(){
  const env=await mounted();
  Object.assign(env.definition,{plugins:[],instructions:[]});
  return env;
}
const bundle=(id:string,body:string,extra=false,version='1.0.0')=>pack({id,name:id,specVersion:'0.4',version,
  runtime:{entry:'quickjs',path:'runtime/main.js',hooks:extra?['agentFinished','runDeleted']:['runDeleted']}},
  '({hooks:{'+(extra?'agentFinished(){},':'')+'async "runDeleted"(param,ctx){'+body+'}}})');
const record=`
  if(!Object.isFrozen(param)||ctx.sessionId!==param.sessionId||
    Object.keys(ctx).sort().join()!=='pluginData,sessionId,signal,world'||ctx.world!==null)throw Error()
  const key={scope:'index',scopeId:param.sessionId,key:param.deletedRunId}
  await ctx.pluginData.delete(key)
  await ctx.pluginData.set({...key,scope:'events',value:param})
`;
it('delivers globally to enabled instances with private data and no unbound state, independently of preset selection and thread',async()=>{
  const {plugins,runtime,open,requests,events,services}=await setup();
  await expect(plugins.install(await pack({id:quest,name:quest,specVersion:'0.4',version:'1.0.0',
    runtime:{entry:'quickjs',path:'runtime/main.js',hooks:['runDeleted']}},'({hooks:{agentFinished(){}}})'))).rejects.toThrow();
  await installAndEnable(plugins,await bundle(quest,record));
  await installAndEnable(plugins,await bundle(peer,'throw Error("private")',true));
  expect(plugins.extension(quest)?.hooks).toEqual(['runDeleted']);
  expect(plugins.list().map(p=>[p.id,p.hooks])).toEqual([[peer,['agentFinished','runDeleted']],[quest,['runDeleted']]]);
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
    expect(log).toHaveBeenCalledWith({code:'HOOK_UNAVAILABLE',id:quest,name:'runDeleted'});
    await new Promise<void>(resolve=>setImmediate(resolve));
    expect(slow).toHaveBeenCalledTimes(16);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(runtime.busy()).toBe(false);
  }finally{vi.useRealTimers();log.mockRestore();}
});

it('prevents late finish writes from reviving deleted run data or a conditionally deleted private row',async()=>{
  const {runtime,open,plugins,notices}=await setup();
  await installAndEnable(plugins,await pack({id:quest,name:quest,specVersion:'0.4',version:'1.0.0',
    runtime:{entry:'quickjs',path:'runtime/main.js',hooks:['agentFinished','runDeleted']}},
    `({hooks:{
      async agentFinished(param,ctx){
        const key={scope:'index',scopeId:ctx.execution.sessionId,key:ctx.execution.runId}
        const {id,version}=await ctx.pluginData.set({...key,value:'pending'})
        await ctx.runData.set({key:'state',value:1})
        await ctx.events.emit({event:'ready',data:{}})
        let blocked=0
        try{await ctx.runData.set({key:'state',value:2})}catch{blocked++}
        try{await ctx.pluginData.set({...key,value:'late',ifMatch:{id,version}})}catch{blocked++}
        await ctx.pluginData.set({...key,scope:'result',value:blocked})
      },
      async runDeleted(param,ctx){${record}}
    }})`));
  // Delete while the guest awaits its event RPC. The ordinary hook queue can then drain in order.
  const store=plugins.data(quest);
  const emitted=vi.spyOn(notices,'push').mockImplementationOnce(notice=>{
    const runId=notice.data.runId!;
    runtime.deleteTail('s','main',runId);
    void store.delete({scope:'index',scopeId:'s',key:runId});
    return 1;
  });
  const {runId}=await open().run(input,observer);
  const key={scope:'index',scopeId:'s',key:runId};
  await expect.poll(()=>store.get({...key,scope:'result'})).toMatchObject({value:2});
  expect(emitted).toHaveBeenCalledOnce();
  await expect.poll(()=>store.get({...key,scope:'events'})).toMatchObject({value:{deletedRunId:runId}});
  expect(await store.get(key)).toBeNull();
});

it('takes delete subscriptions from the enabled package at deletion time',async()=>{
  const {plugins,runtime,open}=await setup();
  await installAndEnable(plugins,await bundle(quest,record,true));
  const {runId}=await open().run(input,observer);
  await plugins.enabled(quest,false);
  runtime.deleteTail('s','main',runId);
  const next=await plugins.install(await bundle(quest,record,true,'1.0.1'));
  expect(next.enabled).toBe(false);
  const again=await open().run(input,observer);
  await plugins.enabled(quest,true);
  runtime.deleteTail('s','main',again.runId);
  await expect.poll(()=>runtime.busy()).toBe(false);
  expect(await plugins.data(quest).get({scope:'events',scopeId:'s',key:runId})).toBeNull();
  expect(await plugins.data(quest).get({scope:'events',scopeId:'s',key:again.runId})).toMatchObject({version:1});
});
