import {it,expect,onTestFinished} from 'vitest';
import {environment,input,observer} from './fixtures/session-sources.js';

const messages=[
  {role:'system' as const,content:'<%= doNotExpand %>'},
  {role:'user' as const,content:'  keep leading whitespace\n'},
  {role:'assistant' as const,content:'next'},
];

it('preserves caller messages across two plugin tool batches without re-entering the preset or thread',async()=>{
  const {requests,open,add,script,calls,order,thread,target,events,runtime}=await environment();
  onTestFinished(()=>runtime.close());
  add();
  await open().run(input,observer);
  const before={runs:thread.runs(target),usage:thread.usage(target),tip:thread.tip(target)};
  requests.length=calls.length=events.length=0;
  const steps:string[]=[];
  runtime.register('demo/observer',{hooks:{
    agentStarted:()=>steps.push('start'),beforeModelRequest:p=>steps.push('before'+p.requestIndex),
    afterModelRequest:p=>steps.push('after'+p.requestIndex),agentFinished:p=>steps.push(p.status),
    beforeCompaction:()=>steps.push('compressed'),messageCommitted:()=>steps.push('stored'),
  }});
  script.push('t4_demo_p3','t1_demo_p1');
  const reply=await open().complete({messages,plugins:['demo/p3','demo/p1']});
  expect(reply.usage.totalTokens).toBe(21);
  expect(steps).toEqual(['start','before1','after1','before2','after2','before3','after3','completed']);
  expect(order('exec')).toEqual(['t4','t1']);
  expect(order('bind')).toEqual(['demo/p3','demo/p1']);
  expect(order('variables')).toEqual([]);
  expect(order('context')).toEqual([]);
  expect(calls).not.toContain('resolve');
  for(const [i,q] of requests.entries()){
    expect(q.messages).toHaveLength(3+i*2);
    expect(q.messages.slice(0,3)).toMatchObject([messages[0],messages[1],{role:'assistant',content:[{type:'text',text:'next'}]}]);
    expect(q.tools.map(t=>t.name)).toEqual(['t4_demo_p3','t5_demo_p3','t1_demo_p1','t2_demo_p1']);
    expect(q.messages.slice(3).map(m=>m.role)).toEqual(Array(i).fill(['assistant','toolResult']).flat());
  }
  expect(events).toMatchObject([
    {name:'agent.started',data:{mode:'complete'}},
    {name:'agent.finished',data:{mode:'complete',status:'completed'}},
  ]);
  expect({runs:thread.runs(target),usage:thread.usage(target),tip:thread.tip(target)}).toEqual(before);
});

it('selects no implicit providers and rejects missing, disabled, duplicate or invented sources before sending',async()=>{
  const {requests,open,add,services,runtime,id}=await environment();
  onTestFinished(()=>runtime.close());
  add();
  await open().complete({messages});
  expect(requests[0]!.tools).toEqual([]);
  await runtime.complete({messages,modelConfigId:id,plugins:['demo/p2']});
  expect(requests[1]!.tools.map(t=>t.name)).toEqual(['t3_demo_p2']);
  services.pluginStatus=id=>id==='demo/p1'?'disabled':'missing';
  for(const plugins of [['*'],['demo/p2','demo/p2'],['demo/p1'],['demo/absent'],['demo/p1#tool']])
    await expect(open().complete({messages,plugins})).rejects.toThrow();
  for(const extra of [{input:'x'},{agentId:'x'},{threadId:'x'},{caller:'fake'},{tools:[]},{contextRunId:'old'}])
    await expect(open().complete({...extra,messages})).rejects.toThrow();
  expect(requests).toHaveLength(2);
});

it('reports a truncated temporary reply as failed without forwarding partial text',async()=>{
  const {services,open,runtime}=await environment();
  onTestFinished(()=>runtime.close());
  const bind=services.bindText;
  services.bindText=async(...args)=>{
    const model=await bind(...args);
    return {...model,async request(req){
      const reply=await model.request(req);
      reply.message.stopReason='length';
      return reply;
    }};
  };
  const observed:unknown[]=[];
  runtime.register('demo/self',{instanceId:'live',hooks:{agentFinished:p=>observed.push(p)}});
  const value=await open().complete({messages},{},undefined,{verify(){},
    caller:{kind:'plugin',providerId:'demo/self',componentId:'c',instance:'live'}});
  expect(value).toMatchObject({text:'output',finishReason:'length'});
  expect(observed).toMatchObject([{status:'failed',finishReason:'length',usage:{totalTokens:7}}]);
  expect(observed[0]).not.toHaveProperty('text');
});
