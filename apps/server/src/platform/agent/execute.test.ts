import {it,expect,vi} from 'vitest';
import {run,execute,complete} from './index.js';
import {parseDefinition} from './definition.js';
import {call,text,fixture,definition,script,old,tool,temporaryMeta,directMeta} from './testing/fixture.js';
import type {ExecutionHooks,Steps} from './hooks.js';
import type {CapabilityProvider} from './capabilities.js';
import type {Assistant} from './model.js';

const use={...definition,plugins:['demo/p'],
  instructions:[{id:'node',content:'<%- variables["demo/p"].name %>'}]};
const provider:CapabilityProvider={provider:{providerType:'plugin' as const,providerId:'demo/p'},variablePath:['variables','demo/p'],variables:()=>({name:'hello'}),
  dynamicContext:()=>[{key:'temp',title:'Temporary',retention:'temporary',content:'temp'},{key:'keep',title:'Keep',detail:'trigger',retention:'history',content:'keep'}],
  tools:()=>[tool('A'),tool('B')]};
const names=(['beforeCompaction','afterCompaction','beforeModelRequest','afterModelRequest','messageCommitted'] as const);
function trace() {
  const hooks:ExecutionHooks={};
  const events:{name:string;event:Steps[keyof Steps]}[]=[];
  for(const name of names) hooks[name]=(event:Steps[keyof Steps])=>events.push({name,event});
  return {hooks,events};
}

it('formal execution compacts once and reuses preparations during both tool batches',async()=>{
  const f=fixture([[old(1,3300)]]);
  const progress=vi.spyOn(f.task.record,'progress');
  const {requests,model}=script(text('summary'),call('A_demo_p'),call('B_demo_p'),text());
  const {hooks,events}=trace();
  const p:CapabilityProvider={...provider,variables:s=>{f.log.push('variables');return provider.variables!(s);},
    dynamicContext:s=>{f.log.push('context');return provider.dynamicContext!(s);},tools:s=>{f.log.push('tools');return provider.tools!(s);}};
  const done=await run({...f.task,model,definition:use,providers:[p],hooks},f.observer);
  expect(done).toMatchObject({status:'completed',usage:{totalTokens:12,complete:true}});
  expect(f.log.filter(l=>l!=='progress')).toEqual(['tools','history','variables','context','accept','accepted','cut',
    'assistant','result','assistant','result','assistant','settle']);
  expect(requests.map(r=>r.phase)).toEqual(['compaction','initial','continuation','continuation']);
  expect(progress.mock.calls[0]?.[1]).toBeUndefined();
  expect(progress).toHaveBeenLastCalledWith(expect.objectContaining({totalTokens:12}),expect.objectContaining({
    diagnostics:{modelId:'mock',latestContext:{inputTokens:2,outputTokens:1,cacheReadTokens:0,cacheWriteTokens:0,
      totalTokens:3,maxContextTokens:1000,maxOutputTokens:128}},
  }));
  expect(requests.every(r=>r.maxRetries===0)).toBe(true);
  expect(requests[0]?.tools).toEqual([]);
  expect(requests[1]?.messages.map(m=>m.content)).toEqual(['hello','Previous summary:\nsummary','temp','keep',f.task.input]);
  expect(requests[3]?.messages.slice(0,5)).toEqual(requests[1]?.messages);
  expect(requests[3]?.messages.slice(5).map(m=>m.role)).toEqual(['assistant','toolResult','assistant','toolResult']);
  expect(f.admissions[0]?.contexts).toEqual([{type:'context',provider:provider.provider,
    payload:{key:'keep',title:'Keep',detail:'trigger',message:requests[1]?.messages[3]}}]);
  expect(events.map(e=>e.name)).toEqual(['messageCommitted','beforeCompaction','beforeModelRequest','afterModelRequest','afterCompaction',
    ...Array(2).fill(['beforeModelRequest','afterModelRequest','messageCommitted','messageCommitted']).flat(),
    'beforeModelRequest','afterModelRequest','messageCommitted']);
  expect(events[4]?.event).toMatchObject({entryId:'E3',persisted:true,firstKeptEntryId:'E1'});
  const replay=script(text());
  await execute({meta:temporaryMeta('one'),definition,model:replay.model,input:'next',history:fixture([[{...f.admissions[0]!.contexts[0]!,entryId:'E1',seq:1,runId:'r'}],
    [{...old(2,1),runId:'r',payload:{message:f.admissions[0]!.input}}]]).task.history});
  expect(replay.requests[0]?.messages.map(m=>m.content)).toEqual(['keep',f.task.input,'next']);
});

it('records cache reads and writes from the continuation alone even when the first request is missing usage',async()=>{
  const f=fixture();
  const progress=vi.spyOn(f.task.record,'progress');
  const {model}=script();
  const usage={inputTokens:21,outputTokens:5,cacheReadTokens:7,cacheWriteTokens:3,totalTokens:26,complete:true};
  vi.spyOn(model,'request').mockResolvedValueOnce({message:call('A_demo_p')}).mockResolvedValueOnce({message:text(),usage});
  const done=await run({...f.task,model,definition:use,providers:[provider]},f.observer);
  expect(done.usage).toEqual({...usage,complete:false});
  expect(progress.mock.calls.at(-1)?.[1]?.diagnostics.latestContext).toMatchObject({
    inputTokens:21,outputTokens:5,cacheReadTokens:7,cacheWriteTokens:3,totalTokens:26,
  });
});

it('temporary compression is in memory, rejected and pending hooks cannot deny actions',async()=>{
  const {task}=fixture([[old(1,3300)]]);
  const post=vi.fn(),compact=vi.fn(),committed=vi.fn();
  const result=await execute({meta:temporaryMeta('one'),model:script(text('sum'),call('A_demo_p'),text()).model,definition:use,history:task.history,
    providers:[provider],input:'input',hooks:{beforeCompaction:()=>({deny:true}),afterCompaction:post,afterModelRequest:()=>new Promise(()=>{}),
      messageCommitted:committed,beforeModelRequest:()=>{throw Error('ignore');}}},{compact});
  expect(result.usage.totalTokens).toBe(9);
  for(const fn of [compact,post]) expect(fn).toHaveBeenCalledWith(expect.objectContaining({persisted:false,entryId:null}));
  expect(committed).not.toHaveBeenCalled();
});

it('consumes only prepared candidates and rejects duplicate dependencies or duplicate origins',async()=>{
  const def=parseDefinition({...definition,plugins:['demo/p1','demo/p3']});
  expect(()=>parseDefinition({...def,plugins:['demo/p3','demo/p3']})).toThrow();
  expect(()=>parseDefinition({...def,tools:[]})).toThrow();
  expect(()=>parseDefinition({...def,instructions:[{id:'x',content:'<%= ( %>'}]})).toThrow();
  const {model,requests}=script(text(),text());
  const p:CapabilityProvider={provider:{providerType:'plugin',providerId:'demo/p3'},tools:()=>[tool('t4')]};
  await execute({meta:temporaryMeta(),definition:def,model,providers:[p],input:'a'});
  await execute({meta:temporaryMeta(),definition,model,providers:[],input:'b'});
  expect(requests.map(r=>r.tools.map(t=>t.name))).toEqual([['t4_demo_p3'],[]]);
  await expect(execute({meta:temporaryMeta(),definition:def,model,providers:[p,p],input:'a'})).rejects.toThrow('INVALID_PROVIDER');
});

it('counts unrelated tools in the lookback and exposes only matching data from preceding batches',async()=>{
  const f=fixture(),seen:unknown[]=[];
  const {model,requests}=script(call('A_demo_p','A_demo_p'),call('B_demo_p'),call('A_demo_p'),
    call('B_demo_p','B_demo_p'),call('A_demo_p'),text());
  const done=await run({...f.task,model,definition:{...use,context:{...use.context,maxContextTokens:3800}},
    providers:[{...provider,tools:()=>[
      {...tool('A'),recentResults:2,execute(_args,_signal,id,recent){
        seen.push(recent);
        return {text:'ok',data:{secret:id}};
      }},
      {...tool('B'),execute:()=>({text:'ok',data:{secret:'unrelated'}})},
    ]}]},f.observer);
  expect(done.status).toBe('completed');
  expect(seen).toEqual([[],[],[{secret:'call1'}],[]]);
  expect(JSON.stringify(requests.map(q=>q.messages))).not.toContain('secret');
});

it('pairs tool titles and data in call order despite parallel completion',async()=>{
  const f=fixture(),order:string[]=[];
  const done=await run({...f.task,definition:use,model:script(call('A_demo_p','B_demo_p'),text()).model,providers:[{...provider,
    tools:()=>['A','B'].map(name=>({...tool(name),title:'Tool '+name,async execute(){
      if(name==='A') await new Promise(resolve=>setTimeout(resolve,10));
      order.push(name);
      return {text:name,data:{name}};
    }}))}]},f.observer);
  expect(done.status).toBe('completed');
  expect(order).toEqual(['B','A']);
  expect(f.results.map(r=>r.display)).toEqual([{label:'Tool A'},{label:'Tool B'}]);
  expect(f.results.map(r=>[r.order,r.message.toolCallId,r.data?.name])).toEqual([[0,'call0','A'],[1,'call1','B']]);
});

it.each(['invalid','unbound','duplicate','result','extra field','throw'] as const)('stops after %s without successful data',async mode=>{
  const f=fixture();
  const fn=vi.fn(()=>{
    if(mode==='throw')throw Error();
    if(mode==='extra field')return {text:'ok',summary:'unexpected'};
    return {text:'ok',references:[]};
  });
  const answer=mode==='unbound'?call('X'):mode==='duplicate'?call('A_demo_p','A_demo_p'):call('A_demo_p');
  if(mode==='duplicate') Object.assign(answer.content[1]!,{id:'call0'});
  const {model,requests}=script(answer);
  const done=await run({...f.task,model,definition:use,providers:[{...provider,tools:()=>[{...tool('A'),execute:fn,
    parameters:{type:'object',required:mode==='invalid'?['x']:[],properties:{x:{type:'string'}}}}]}]},f.observer);
  expect(done.status).toBe('stopped');
  expect(fn).toHaveBeenCalledTimes(['throw','result','extra field'].includes(mode)?1:0);
  expect(requests).toHaveLength(1);
  expect(f.results.every(r=>!r.data && r.message.isError)).toBe(true);
});

it.each(['before','after'])('cancels %s receipt',async when=>{
  const f=fixture(),{model,requests}=script(text());
  if(when==='before') f.controller.abort();
  const result=run({...f.task,model,definition:use,providers:[provider]},{accepted:()=>f.controller.abort()});
  if(when==='before') await expect(result).rejects.toThrow();
  else expect(await result).toMatchObject({status:'stopped',stopReason:'cancelled'});
  expect(f.admissions.length).toBe(when==='before'?0:1);
  expect(f.log.filter(l=>l==='settle')).toHaveLength(f.admissions.length);
  expect(requests).toHaveLength(0);
});

it.each(['budget','conflict','reject','thinking','length','summary'] as const)('retains accepted data on %s',async mode=>{
  const f=fixture(mode==='summary'?[[old(1,3300)]]:[]);
  const {hooks,events}=trace();
  const def={...use,...(mode==='budget' && {context:{...use.context,maxContextTokens:10}})};
  const {model,requests}=script(mode==='length'?{...text(),stopReason:'length'}:text(''));
  if(mode==='thinking'||mode==='reject') model.request=async r=>{
    requests.push(r);
    if(mode==='thinking') r.onPartial({...text(),content:[{type:'thinking',thinking:'fragment'}]});
    throw Error('CONNECTION_FAILED');
  };
  const done=await run({...f.task,model,hooks,definition:def,providers:[provider,{provider:{providerType:'plugin',providerId:'demo/q'},tools:()=>[tool('A')]}]},f.observer);
  expect(done.status).toBe('stopped');
  expect(f.admissions[0]?.contexts).toHaveLength(1);
  expect(requests).toHaveLength(mode==='budget'?0:1);
  if(mode==='conflict')expect(requests[0]?.tools.map(t=>t.name)).toEqual(['A_demo_p','B_demo_p','A_demo_q']);
  expect(events.filter(e=>e.name==='beforeModelRequest')).toHaveLength(requests.length);
  expect(events.filter(e=>e.name==='afterModelRequest')).toHaveLength(requests.length);
  if(mode==='thinking') expect(f.answers.map(m=>m.status)).toEqual(['streaming','partial']);
  if(mode==='length') expect(done.stopReason).toBe('length');
  expect(f.log.filter(l=>l==='settle')).toHaveLength(1);
});

it.each(['accept','assistant','toolResult','progress','settle'] as const)('never retries a failed %s',async key=>{
  const f=fixture(),{requests,model}=script(call('A_demo_p'),text());
  const fail=vi.fn(()=>{throw Error('WRITE_FAILED');});
  f.task.record[key]=fail;
  const assistant=vi.fn(),tool=vi.fn(),usage=vi.fn();
  const promise=run({...f.task,model,definition:use,providers:[provider]},{...f.observer,assistant,tool,usage});
  if(key==='accept'||key==='settle') await expect(promise).rejects.toThrow('WRITE_FAILED');
  else expect(await promise).toMatchObject({status:'stopped',stopReason:'WRITE_FAILED'});
  expect(fail).toHaveBeenCalledOnce();
  expect(requests.length).toBe(key==='accept'?0:key==='settle'?2:1);
  expect(assistant).toHaveBeenCalledTimes(f.answers.length);
  expect(tool).toHaveBeenCalledTimes(f.results.length);
  expect(usage).toHaveBeenCalledTimes(f.log.filter(entry=>entry==='progress').length);
});

it('complete preserves explicit ordering and parameters and has no implicit calls',async()=>{
  const {model,requests}=script({...text(),stopReason:'length'},call('A_demo_p'));
  const messages=[{role:'user' as const,content:'<%= input %>'},{role:'system' as const,content:'last'}];
  const reply=await complete({meta:directMeta(),model,messages,options:{maxOutputTokens:12,temperature:0}});
  expect(reply.finishReason).toBe('length');
  expect(requests[0]).toMatchObject({messages,tools:[],maxRetries:0,options:{temperature:0,maxOutputTokens:12}});
  await expect(complete({meta:directMeta(),model,messages})).rejects.toThrow('MODEL_OUTPUT_INVALID');
  expect(requests.length).toBe(2);
});

it('independent cancellation ignores a late stream and missing usage stays unknown',async()=>{
  const c=new AbortController(),emit=vi.fn();
  let late!:(m:Assistant)=>void;
  const {model}=script();
  model.request=async q=>new Promise(()=>{late=q.onPartial;});
  const slow=execute({meta:temporaryMeta(),definition,model,input:'one',signal:c.signal},{delta:emit});
  await vi.waitFor(()=>expect(late).toBeDefined());
  const fast=execute({meta:temporaryMeta(),definition,model:{...model,request:async()=>({message:text('two')})},input:'two'});
  c.abort();
  await expect(slow).rejects.toThrow();
  late(text());
  expect(emit).not.toHaveBeenCalled();
  expect(await fast).toMatchObject({text:'two',usage:{complete:false}});
});

it('isolates invalid data without running accessors, logs only required template paths once for both modes',async()=>{
  const leak=vi.fn(()=>42);
  const p={...provider,variables:()=>Object.defineProperty({},'x',{get:leak,enumerable:true})};
  const f=fixture();
  const def={...use,instructions:[{id:'missing',content:'前<%- variables["demo/p"].x %>后'}]};
  const {requests,model}=script(text());
  const common={input:f.task.input,model,definition:def,providers:[p]};
  await expect(run({...f.task,...common},f.observer)).rejects.toThrow();
  await expect(execute({meta:temporaryMeta(),...common,providers:[provider]})).rejects.toThrow(/TEMPLATE_VARIABLE_MISSING.*missing.*column.*6/);
  expect(leak).not.toHaveBeenCalled();
  expect(f.admissions).toHaveLength(0);
  expect(requests).toHaveLength(0);
});

it('renders lazy bodies only for selected providers and never passes the renderer to tools',async()=>{
  const {model,requests}=script(text());
  const p:CapabilityProvider={...provider,bodies:[{key:'k',prompt:'<%- variables["demo/p"].name %>'},
    {key:'always',path:['variables','demo/p','body'],prompt:'<%- variables["demo/p"].name %>!'},
    {key:'unused',prompt:'<% throw Error() %>'}],
    async dynamicContext(s,render){return [{key:'k',title:'Body',retention:'history',content:(await render!(['k'],s.signal))[0]!}];}};
  await execute({meta:temporaryMeta(),definition:{...use,instructions:[{id:'i',content:'<%- variables["demo/p"].body %>'}]},input:'X',model,providers:[p]});
  expect(requests[0]?.messages.map(m=>m.content)).toEqual(['hello!','hello','X']);
});

it('advances across pages while limiting resident groups and rejects a non-reducing summary',async()=>{
  const {task}=fixture(Array.from({length:90},(_,i)=>[old(i+1,470)]));
  const {model,requests}=script();
  model.request=async r=>{requests.push(r);return {message:text('short')};};
  const compact=vi.fn();
  const result=await execute({meta:temporaryMeta('one'),definition,input:'X',model,history:task.history},{compact});
  expect(compact.mock.calls.length).toBeGreaterThan(5);
  expect(compact.mock.calls.every(([event])=>!event.persisted && event.entryId===null)).toBe(true);
  expect(new Set(compact.mock.calls.map(([e])=>e.coveredThroughEntryId)).size).toBe(compact.mock.calls.length);
  expect(result.diagnostics.find(d=>d.event==='budget')?.peakGroups).toBeLessThan(10);
  expect(requests.at(-1)?.messages.at(-1)?.content).toBe('X');
  const large=script(text('y'.repeat(3900)));
  await expect(execute({meta:temporaryMeta('one'),definition,input:'X',model:large.model,history:task.history})).rejects.toThrow('SUMMARY_FAILED');
  expect(large.requests).toHaveLength(1);
});

it('never lets supplied context override the platform message',async()=>{
  const {model,requests}=script(text());
  await expect(execute({meta:temporaryMeta(),definition:use,input:'x',model,providers:[{...provider,dynamicContext:()=>[
    {key:'f',title:'Fake',content:'forged',retention:'history',role:'assistant',reason:'x',timestamp:0}]}]})).rejects.toThrow();
  expect(requests).toHaveLength(0);
});

it('reports ordinary parallel batch overflow and budgets only opted-in results in call order',async()=>{
  const definition={...use,instructions:[],context:{maxContextTokens:65536,maxOutputTokens:8192}};
  for(const limited of [false,true]){
    const mock=script(call('A_demo_p','B_demo_p'),text());
    const model={...mock.model,contextWindow:131072,maxTokens:8192};
    const f=fixture();
    const providers=[{provider:{providerType:'plugin' as const,providerId:'demo/p'},variablePath:['variables','demo/p'],tools:()=>['A','B'].map(name=>({...tool(name),
      ...limited&&name==='A'&&{compact:()=>({text:'too_large'})},
      async execute(){
        if(name==='A')await new Promise(r=>setTimeout(r,5));
        return {text:name.repeat(150*1024)};
      }}))}];
    const result=await run({...f.task,definition,providers,model},f.observer);
    expect(result.stopReason).toBe(limited?null:'CONTEXT_WINDOW_EXCEEDED');
    expect(f.results.map(r=>r.message.content[0]!.text)).toEqual([limited?'too_large':'A'.repeat(150*1024),'B'.repeat(150*1024)]);
    expect(mock.requests).toHaveLength(limited?2:1);
  }
});
it('accounts for escaped summary history before the next turn',async()=>{
  const mock=script(call('A_demo_p'),text());
  const f=fixture();
  const provider={provider:{providerType:'plugin' as const,providerId:'demo/p'},variablePath:['variables','demo/p'],tools:()=>[{...tool('A'),compact:()=>({text:'too_large'}),execute:()=>({text:'"'.repeat(100*1024)})}]};
  await run({...f.task,definition:{...use,instructions:[],context:{maxContextTokens:65536,maxOutputTokens:8192}},
    providers:[provider],model:{...mock.model,contextWindow:90000,maxTokens:8192}},f.observer);
  expect(f.results[0]!.message.content[0]!.text).toBe('too_large');
});
