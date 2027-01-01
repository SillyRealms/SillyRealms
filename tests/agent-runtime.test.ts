import {expect,it,onTestFinished,vi} from 'vitest';
import type {HookInputs} from '@sillyrealms/server/testing';
import {environment,input,observer} from './fixtures/session-sources.js';
import {modelServer} from './fixtures/model-server.js';
import {platformStream,service} from './fixtures/server.js';
import {manifest,pack,installZip} from './fixtures/plugins/index.js';

async function session(){
  const env=await environment();
  env.definition.plugins=[];
  onTestFinished(()=>env.runtime.close());
  return env;
}

it('avoids loading a world, thread or preset for a complete call without consumers',async()=>{
  const {services,open,calls}=await session();
  const display=vi.fn(()=>null);
  services.world={display,provide:vi.fn(),binding:vi.fn(),directory:vi.fn(),revision:vi.fn(),components:vi.fn()};
  const history=vi.spyOn(services.threads,'history');
  const tip=vi.spyOn(services.threads,'tip');
  const reply=await open().complete({messages:[{role:'user',content:'standalone'}]});
  expect(reply.text).toBe('output');
  expect(display).not.toHaveBeenCalled();
  expect(history).not.toHaveBeenCalled();
  expect(tip).not.toHaveBeenCalled();
  expect(calls).not.toContain('resolve');
});

it('rebuilds equivalent preset inputs for each temporary and formal call, including compaction and two tool batches',async()=>{
  const {runtime,open,requests,script,add,order,thread,target,events}=await environment();
  onTestFinished(()=>runtime.close());
  add();
  thread.seed(target,{agentId:'story',content:'x'.repeat(3200)});
  const snapshot=()=>({tip:thread.tip(target),runs:thread.runs(target),usage:thread.usage(target)});
  const before=snapshot();
  const invoke=async(formal:boolean)=>{
    script.push('','t1_demo_p1','t4_demo_p3');
    const reply=formal?await open().run(input,observer):await open().execute(input);
    const payloads=requests.splice(0).map(({phase,tools,messages,options})=>({
      phase,tools,options,messages:messages.map(m=>({...m,timestamp:0})),
    }));
    expect(payloads.map(p=>p.phase)).toEqual(['compaction','initial','continuation','continuation']);
    return {payloads,text:reply.text,usage:reply.usage};
  };
  const first=await invoke(false);
  expect(await invoke(false)).toEqual(first);
  expect(snapshot()).toEqual(before);
  expect(events.map(e=>e.name)).toEqual(['agent.started','agent.finished','agent.started','agent.finished']);
  expect(events.every(e=>e.data.mode==='execute'&&!('runId' in e.data))).toBe(true);
  expect(await invoke(true)).toEqual(first);
  expect(order('context')).toEqual(Array(3).fill(['demo/p1','demo/p2','demo/p3']).flat());
  expect(thread.runs(target).items.length).toBe(before.runs.items.length+1);
});

it.each([0,1,2])('does not infer, commit or charge per observer (%i listeners)',async count=>{
  const {open,runtime,requests,thread,target}=await session();
  const results:HookInputs['agentFinished'][]=[];
  for(let i=0;i<count;i++)runtime.register('test/watch-'+i,{hooks:{
    agentFinished(param){results.push(param);},
  }});
  const result=await open().run(input,observer);
  expect(results).toHaveLength(count);
  for(const param of results)expect(param).toMatchObject({status:'completed',text:result.text,
    throughEntryId:result.throughEntryId,userText:input.input,usage:result.usage});
  expect(requests).toHaveLength(1);
  expect(thread.usage(target).total).toEqual(result.usage);
  expect(thread.runs(target).items).toHaveLength(1);
});

it('starts only after validation, settles preparation failures and overflow once, and excludes unsent requests',async()=>{
  const {runtime,open,requests,thread,target,events}=await session();
  const phases:string[]=[];
  const finished:HookInputs['agentFinished'][]=[];
  const ids=new Set<string>();
  runtime.register('test/watch',{hooks:{
    agentStarted(param,{execution}){ids.add(execution.executionId);phases.push(param.userText??execution.mode);},
    beforeModelRequest(){phases.push('request');},
    agentFinished(param,{execution}){finished.push(param);ids.delete(execution.executionId);phases.push(param.status);},
  }});
  await expect(open().execute({...input,input:'  '})).rejects.toThrow();
  await expect(open().complete({messages:[]})).rejects.toThrow();
  await expect(open().execute({...input,timeoutMs:2**31})).rejects.toThrow();
  await expect(open().run({...input,threadId:'unknown'},observer)).rejects.toThrow('RECORD_NOT_FOUND');
  await expect(open().execute({...input,threadId:'unknown'})).rejects.toThrow('RECORD_NOT_FOUND');
  expect(events).toEqual([]);
  await expect(open().run({...input,agentId:'missing'},observer)).rejects.toThrow('PRESET_MISSING');
  await expect(open().complete({messages:[{role:'user',content:'x'.repeat(20000)}]})).rejects.toThrow('CONTEXT_WINDOW_EXCEEDED');
  expect(phases).toEqual(['test','failed','complete','failed']);
  expect(events.map(e=>[e.name,e.data.mode,e.data.status])).toEqual([
    ['agent.started','run',undefined],['agent.finished','run','failed'],
    ['agent.started','complete',undefined],['agent.finished','complete','failed'],
  ]);
  expect(events.every(e=>!('runId' in e.data))).toBe(true);
  expect(finished.map(x=>x.errorCode)).toEqual(['PRESET_MISSING','CONTEXT_WINDOW_EXCEEDED']);
  expect(finished.every(x=>!('throughEntryId' in x)&&!('text' in x))).toBe(true);
  expect(ids.size).toBe(0);
  expect(requests).toHaveLength(0);
  expect(thread.tip(target)).toBeNull();
});

it('keeps unbound executions out of all session subscriptions while retaining both hooks',async()=>{
  const {runtime,events,id}=await session();
  const started:string[]=[],finished:string[]=[];
  runtime.register('test/global',{hooks:{
    agentStarted(_,ctx){started.push(ctx.execution.executionId);},
    agentFinished(_,ctx){finished.push(ctx.execution.executionId);},
  }});
  await runtime.execute({...input,modelConfigId:id});
  await runtime.complete({modelConfigId:id,messages:[{role:'user',content:'direct'}]});
  expect(started).toHaveLength(2);
  expect(finished).toEqual(started);
  expect(events).toEqual([]);
});

it('cancels timed-out preparation without accepting a run or losing its terminal notification',async()=>{
  const {open,runtime,thread,target,services}=await session();
  const finished:HookInputs['agentFinished'][]=[];
  runtime.register('test/watch',{hooks:{agentFinished(p){finished.push(p);}}});
  services.bindText=async(_,signal)=>{
    if(!signal.aborted)await new Promise<void>(resolve=>signal.addEventListener('abort',()=>resolve(),{once:true}));
    throw signal.reason;
  };
  await expect(open().run({...input,timeoutMs:20},observer)).rejects.toThrow('CANCELLED');
  expect(finished).toMatchObject([{status:'cancelled',errorCode:'CANCELLED'}]);
  expect(thread.tip(target)).toBeNull();
  expect(runtime.busy()).toBe(false);
});

it('keeps identical execution semantics if a trace observer throws at any phase',async()=>{
  const {services,open,runtime,requests}=await session();
  const fail=()=>{throw Error('TRACE_BROKEN');};
  const capture=vi.fn(()=>({begin:fail,finish:fail,update:fail}));
  services.capture=capture;
  const seen:string[]=[];
  runtime.register('test/a',{instanceId:'one',hooks:{agentFinished(param,ctx){
    seen.push([param.status,ctx.execution.caller.type,ctx.execution.tag,param.text].join('/'));
  }}});
  const from={caller:{kind:'plugin' as const,providerId:'test/a',instance:'one',componentId:'cmp'},verify(){}};
  for(const traced of [true,false]){
    const result=await open().execute({...input,tag:'check'},{},undefined,
      {...from,...traced&&{observe:()=>({providerType:'plugin' as const,providerId:'test/a',name:'A'})}});
    expect(result.text).toBe('output');
  }
  expect(capture).toHaveBeenCalledOnce();
  expect(seen).toEqual(Array(2).fill('completed/plugin/check/output'));
  expect(requests).toHaveLength(2);
  expect(requests[0]!.executionId).not.toBe(requests[1]!.executionId);
});

it('projects a verified component identity, tag and temporary response only to the initiating instance over HTTP',async()=>{
  const model=await modelServer('ok','ok');
  const {setup,call,request}=await service(model.url);
  const {session,sessionId,runs}=await setup();
  const ids=['demo/a','demo/b'];
  for(const id of ids){
    await installZip(call,await pack({...manifest,id,agents:undefined,runtime:{entry:'quickjs',path:'runtime/main.js',hooks:['agentFinished']}},
      `({hooks:{async agentFinished(param,ctx){
        const {execution}=ctx
        await ctx.pluginData.set({scope:'test',scopeId:'',key:execution.mode,value:{
          caller:execution.caller,tag:execution.tag??null,text:param.text??null,
          hasInput:'userText' in param||'input' in param||'messages' in param,agent:!!ctx.agent
        }})
      }}})`));
  }
  const bindings:Record<string,{'X-SR-Binding':string}>={};
  for(const id of ids){
    const source=(await call(session+'/ui')).ui.find((row:{providerId:string})=>row.providerId===id);
    const [component]=await call(session+'/ui/components','POST',{providerType:'plugin',providerId:id,version:source.version,components:source.components});
    bindings[id]={'X-SR-Binding':component.binding.token};
  }
  const original=await call(runs);
  const watch=platformStream(await request(session+'/events'));
  for(const mode of ['execute','complete']){
    const req=mode==='execute'?{agentId:'narrative',input:'private'}:
      {messages:[{role:'user',content:'private'}],plugins:[],options:{maxOutputTokens:128}};
    const caller=bindings['demo/a']!;
    const path='/agent/'+mode;
    expect((await request(path,'POST',{...req,sessionId,caller:{type:'platform'}},caller)).ok).toBe(false);
    expect((await request(path,'POST',req,caller)).status).toBe(403);
    const reply=await call(path,'POST',{...req,sessionId,tag:'local'},caller);
    const start=await watch.until('agent.started');
    expect(start).toEqual({mode,sessionId,executionId:expect.any(String),timestamp:expect.any(Number),
      caller:{type:'plugin',id:'demo/a',componentId:'Demo'},
      ...mode==='execute'?{agentId:'narrative',threadId:'main'}:{agentId:null}});
    expect(await watch.until('agent.finished')).toEqual({...start,status:'completed',timestamp:expect.any(Number)});
    for(const id of ids){
      const own=id==='demo/a';
      await expect.poll(async()=> (await call('/plugins/'+id+'/data/get','POST',{scope:'test',scopeId:'',key:mode},bindings[id]!))?.value)
        .toEqual({caller:{type:'plugin',id:'demo/a',componentId:'Demo'},tag:own?'local':null,text:own?reply.text:null,hasInput:false,agent:false});
    }
  }
  expect(watch.events.map(e=>e.event)).toEqual(['agent.started','agent.finished','agent.started','agent.finished']);
  expect(new Set(watch.events.map(e=>e.data.executionId)).size).toBe(2);
  await watch.cancel();
  expect(model.requests).toHaveLength(2);
  expect(await call(runs)).toEqual(original);
},20000);
