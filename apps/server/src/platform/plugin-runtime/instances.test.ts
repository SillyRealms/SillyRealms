import {expect,it,vi} from 'vitest';
import type {Observation,NodeStatus} from '@sillyrealms/contracts/observation';
import {createPluginInstances} from './instances.js';
import {registry} from '../session-runtime/hooks.js';

it('leases subscribers for actual execution modes even without selected providers',async()=>{
  const instances=createPluginInstances();
  const done=()=>{};
  const mixed=instances.prepareRegistration('demo/mixed',{hooks:{
    agentStarted:done,agentFinished:done,beforeModelRequest:done,afterModelRequest:done,
    beforeCompaction:done,afterCompaction:done,
  }},false)();
  const formal=instances.prepareRegistration('demo/formal',{hooks:{runAccepted:done,messageCommitted:done}},false)();
  const compact=instances.prepareRegistration('demo/compact',{hooks:{beforeCompaction:done}},false)();
  for(const ids of [[],['demo/formal']]){
    const task=instances.acquire(ids,'execute');
    expect([...task.bound.keys()]).toEqual(['demo/mixed','demo/compact',...ids]);
    expect([...task.subscribers.keys()]).toEqual(['agentStarted','agentFinished','beforeModelRequest',
      'afterModelRequest','beforeCompaction','afterCompaction']);
    task.release();
  }
  const direct=instances.acquire([],'complete');
  expect([...direct.bound.keys()]).toEqual(['demo/mixed']);
  expect([...direct.subscribers.keys()]).toEqual(['agentStarted','agentFinished','beforeModelRequest','afterModelRequest']);
  direct.release();
  const task=instances.acquire([],'run');
  expect(task.subscribers.get('agentFinished')?.[0]?.[0]).toBe('demo/mixed');
  expect(task.subscribers.get('runAccepted')?.[0]?.[0]).toBe('demo/formal');
  task.release();
  const ui=instances.acquire(['demo/formal']);
  expect(ui.subscribers.size).toBe(0);
  ui.release();
  await Promise.all([mixed(),formal(),compact()]);
  expect(instances.acquire([],'execute').bound.size).toBe(0);
  instances.close();
});

const identity={executionId:'first',agentId:'a',sessionId:'s',threadId:'main',
  mode:'run',modelConfigId:'m',caller:{type:'platform'}} as const;
const finished={timestamp:1,status:'completed'} as const;

it('projects private replies and tags to the actual originating instance only',()=>{
  const reg=registry(createPluginInstances);
  const original=vi.fn(),replacement=vi.fn(),subscriber=vi.fn();
  const id='demo/owner';
  reg.register(id,{instanceId:'v1',hooks:{agentFinished:original}});
  reg.register('demo/peer',{instanceId:'peer',hooks:{agentFinished:subscriber}});
  const execution={mode:'complete',executionId:'temp',modelConfigId:'m',tag:'private',
    caller:{type:'plugin',id,componentId:'panel'}} as const;
  const first=reg.acquire([],'complete');
  const param={...finished,text:'reply'};
  reg.prepareRegistration(id,{instanceId:'v2',hooks:{agentFinished:replacement}},true)();
  first.dispatch('agentFinished',param,execution,{instance:'v1'});
  first.release();
  expect(original).toHaveBeenCalledWith(param,expect.objectContaining({execution}));
  expect(replacement).not.toHaveBeenCalled();
  const next=reg.acquire([],'complete');
  next.dispatch('agentFinished',param,{...execution,executionId:'other'},{instance:'v1'});
  next.release();
  expect(original).toHaveBeenCalledOnce();
  expect(replacement).toHaveBeenCalledOnce();
  expect(subscriber).toHaveBeenCalledTimes(2);
  for(const [visible,ctx] of [...subscriber.mock.calls,...replacement.mock.calls]){
    expect(visible).toEqual(finished);
    expect(Object.isFrozen(visible)).toBe(true);
    expect(ctx.execution).not.toHaveProperty('tag');
    expect(Object.isFrozen(ctx.execution.caller)).toBe(true);
    for(const key of ['runData','state','events','sessionId'])expect(ctx).not.toHaveProperty(key);
  }
  reg.close();
});

it.each([
  {handlers:[],expected:'completed'},
  {handlers:['completed','completed'],expected:'completed'},
  {handlers:['failed','failed'],expected:'failed'},
  {handlers:['failed','completed'],expected:'partialFailure'},
  {handlers:['failed','cancelled'],expected:'partialFailure'},
  {handlers:['completed','cancelled'],expected:'partialFailure'},
  {handlers:['cancelled','cancelled'],expected:'partialFailure'}
])('summarizes $handlers as $expected after all handlers settle',async({handlers,expected})=>{
  const reg=registry(createPluginInstances);
  handlers.forEach((status,i)=>reg.register(String(i),{hooks:{async agentFinished(){
    if(status==='failed')throw Error('failed');
  }}}));
  const results:NodeStatus[]=[];
  const summary=vi.fn();
  const trace:Observation={
    begin(kind,meta){
      const index=meta?.index??0;
      return {nodeId:String(index),put(){},
        end(status='completed',extra){
          if(kind==='hook')summary(status,extra?.count);
          else results[index-1]=status;
        },
        fail(_,cancelled){results[index-1]=cancelled?'cancelled':'failed';}
      };
    },
    update(){},finish(){}
  };
  const plan=reg.acquire([],'run');
  plan.dispatch('agentFinished',finished,{...identity,runId:'first'},{trace});
  if(handlers.some(status=>status!=='failed'))expect(summary).not.toHaveBeenCalled();
  handlers.forEach((status,i)=>{if(status==='cancelled')plan.bound.get(String(i))!.abort.abort();});
  await Promise.resolve();
  plan.release();
  expect(results).toEqual(handlers);
  expect(summary).toHaveBeenCalledExactlyOnceWith(expected,handlers.length);
});

const change={event:'state.changed',data:{version:1}};
it('scopes each notification to its own callback and original target, even without trace',async()=>{
  const send=vi.fn(),reg=registry(createPluginInstances,send);
  let release!:()=>void;
  const held=new Promise<void>(resolve=>{release=resolve;});
  const old: (()=>Promise<void>)[]=[];
  const noSession=vi.fn();
  reg.register('demo/notice',{hooks:{
    agentStarted(_,ctx){
      old.push(()=>ctx.events!.emit(change));
      return ctx.events!.emit(change);
    },
    async agentFinished(_,ctx){
      const emit=()=>ctx.events!.emit(change);
      old.push(emit);
      if(ctx.execution.runId==='first')await held;
      await emit();
    },
    beforeModelRequest(_,ctx){noSession(Object.keys(ctx));},
  }});
  const plan=reg.acquire([],'run');
  plan.dispatch('agentStarted',{timestamp:1,userText:'x'},identity);
  plan.dispatch('agentFinished',finished,{...identity,runId:'first'});
  plan.dispatch('agentFinished',finished,{...identity,sessionId:'other',threadId:'side',executionId:'next',runId:'next'});
  const temp=reg.acquire([],'execute');
  temp.dispatch('beforeModelRequest',{timestamp:1,modelId:'m',phase:'initial',requestIndex:1},
    {executionId:'temp',mode:'execute',agentId:'a',caller:{type:'platform'},modelConfigId:'m'});
  expect(noSession).toHaveBeenCalledWith(expect.arrayContaining(['signal','captureError','execution']));
  expect(noSession.mock.calls[0]![0]).not.toContain('events');
  temp.release();
  plan.release();
  release();
  await held;
  await Promise.resolve();
  expect(send.mock.calls.map(([v])=>v)).toEqual([
    {provider:{providerType:'plugin',providerId:'demo/notice'},event:change.event,data:{sessionId:'s',threadId:'main',timestamp:expect.any(Number),payload:change.data}},
    {provider:{providerType:'plugin',providerId:'demo/notice'},event:change.event,data:{sessionId:'other',threadId:'side',runId:'next',timestamp:expect.any(Number),payload:change.data}},
    {provider:{providerType:'plugin',providerId:'demo/notice'},event:change.event,data:{sessionId:'s',threadId:'main',runId:'first',timestamp:expect.any(Number),payload:change.data}},
  ]);
  for(const emit of old)await expect(emit()).rejects.toThrow('HOOK_EXPIRED');
  expect(send).toHaveBeenCalledTimes(3);
});
it('drains retained emitters across retirement and expires them on return, failure or shutdown',async()=>{
  const send=vi.fn(),reg=registry(createPluginInstances,send),input={...identity,runId:'first'};
  const log=vi.spyOn(console,'error').mockImplementation(()=>{});
  try{
    for(const action of ['return','throw','abort','replace','shutdown']){
      let emit!:()=>Promise<void>;
      const off=reg.register('test/quest',{hooks:{agentFinished(_,ctx){
        emit=()=>ctx.events!.emit(change);
        if(action==='throw')throw Error('failed');
        if(action!=='return')return new Promise<void>(resolve=>ctx.signal.addEventListener('abort',()=>resolve(),{once:true}));
      }}});
      const plan=reg.acquire(['test/quest'],'run');
      plan.dispatch('agentFinished',finished,input);
      plan.release();
      const replacement=action==='replace'?reg.prepareRegistration('test/quest',{hooks:{}},true)():undefined;
      if(action==='abort')off();
      if(action==='abort'||action==='replace'){
        await emit();
        const next=reg.acquire(['test/quest']);
        expect(next.bound.get('test/quest')?.hooks?.agentFinished).toBeUndefined();
        next.release();
      }
      reg.close();
      await expect(emit()).rejects.toThrow('HOOK_EXPIRED');
      off();
      replacement?.();
    }
    expect(send).toHaveBeenCalledTimes(2);
  }finally{log.mockRestore();}
});

it('leases only requested plugins and subscribers for the current execution mode',()=>{
  const reg=registry(createPluginInstances);
  const inUse=(id:string)=>reg.inUse(id,()=>false);
  for(let n=0;n<100;n++){
    const id='test/p'+n;
    reg.register(id,{source:{id,title:id,tools:[]},...n===0&&{hooks:{runAccepted(){}}}});
  }
  const lease=reg.acquire(['test/p0','test/p0','test/p1'],'run');
  expect([...lease.bound.keys()]).toEqual(['test/p0','test/p1']);
  expect(inUse('test/p0')).toBe(true);
  expect(inUse('test/p2')).toBe(false);
  lease.release();
  expect(inUse('test/p0')).toBe(false);
  const formal=reg.acquire([],'run');
  expect([...formal.bound.keys()]).toEqual(['test/p0']);
  formal.release();
  const temporary=reg.acquire([],'execute');
  expect(temporary.bound.size).toBe(0);
  temporary.release();
  reg.close();
});
