import {expect,it,vi} from 'vitest';
import {liveTextStart,merge,reduce} from './history.js';
import type {Message,Delta,RunPage} from '@sillyrealms/contracts/session-events';
import {matchMessage} from './message-matching.js';
import {readView,methods,outgoing,incoming} from '@sillyrealms/contracts/frame';

const delta=(offset:number,content:string,reasoningOffset=0,thought=''):Delta=>({offset,reasoningOffset,messageId:'m',status:'streaming',
  messages:[{role:'assistant',delta:{content,reasoning_content:thought}}]});
it('handles replay, gaps, UTF16 and independent reasoning, then seals the message',()=>{
  const base:Message={id:'m',content:'小馆开门',timestamp:1,status:'streaming',role:'assistant',reasoning_content:'好🧠'};
  const d=delta(2,'开门迎客',3,'啊');
  const added=merge(base,d,2)!;
  expect(liveTextStart(base)).toBeUndefined();
  expect(liveTextStart(added)).toBe(base.content.length);
  expect(liveTextStart(merge(added,delta(6,'。'),2)!)).toBe(base.content.length);
  expect(liveTextStart(merge(base,delta(2,'开门'),2)!)).toBeUndefined();
  expect(liveTextStart({...added})).toBeUndefined();
  expect(added).toMatchObject({content:'小馆开门迎客',reasoning_content:'好🧠啊'});
  expect(merge(added,d,3)).toEqual(added);
  expect(merge(added,delta(9,'x'),3)).toBeNull();
  const done=merge(added,{...d,status:'complete',messages:[{...d.messages[0],snapshot:{content:'小馆开门迎客。'}}]},3)!;
  expect(liveTextStart(done)).toBeUndefined();
  expect(merge(done,delta(7,'!'),3)).toBe(done);
});
it('ignores secondary threads and replays overlapping main run events only once',()=>{
  const page:RunPage={activeRunId:null,tipEntryId:null,items:[],nextCursor:null,hasMore:false};
  const data={threadId:'main',sessionId:'s',timestamp:4,runId:'r',model:null,provider:null};
  const fresh={...data,agentId:'n',tipEntryId:'u',messages:[{id:'u',timestamp:4,content:'?',role:'user',status:'complete'}]} as const;
  const missing:string[]=[];
  const reload=(id:string)=>missing.push(id);
  expect(reduce(page,{provider:null,event:'run.created',data:{...fresh,threadId:'other'}},reload)).toBe(page);
  let p=reduce(page,{provider:null,event:'run.created',data:fresh},reload);
  for(const item of [delta(0,'小馆开门'),delta(2,'开门迎客'),delta(2,'开门迎客'),delta(9,'gap')]){
    p=reduce(p,{provider:null,event:'run.delta',data:{...data,...item}},reload);
  }
  expect(missing).toEqual(['r']);expect(p.items[0]?.messages[1]?.content).toBe('小馆开门迎客');
  p=reduce(p,{provider:null,event:'run.settled',data:{...data,status:'completed',stopReason:null,tipEntryId:'m',savedMessageIds:['m']}},reload);
  expect(p.activeRunId).toBeNull();
  expect(reduce(p,{provider:null,event:'run.delta',data:{...data,...delta(6,'!')}},reload)).toBe(p);
});
it('rejects invalid RPC shapes, cross-target requests and legacy configuration',()=>{
  const v={sessionId:'s',title:'小馆开门',runtimeConfig:{ui:{slots:[],messageRules:[],messageRuleOrder:[]},observationEnabled:false,
    storyAfterExpanded:true,storyRunAsideExpanded:false,agentId:'n',apiModelConfigId:null,thinkingLevel:null,fontSize:16},effectiveAgentId:null,world:null};
  expect(readView(v,'s')).toEqual(v);
  expect(()=>readView(v,'other')).toThrow();
  expect(()=>readView({...v,runtimeConfig:{...v.runtimeConfig,openingId:'xyz'}},'s')).toThrow();
  const notification={type:'notification',event:'state.changed',data:{scope:'session',path:'hp',value:1}};
  expect(incoming.safeParse({...notification,provider:null}).success).toBe(true);
  expect(incoming.safeParse({type:'ui.locate',target:null}).success).toBe(true);
  expect(incoming.safeParse({type:'ui.locate',target:null,pick:true}).success).toBe(false);
  expect(outgoing.safeParse({type:'ui.picked',target:null}).success).toBe(false);
  for(const rejected of [notification,{...notification,provider:'platform'},{...notification,provider:{providerType:'plugin',providerId:'demo/test'},event:'bad/name'}])
    expect(incoming.safeParse(rejected).success).toBe(false);
  expect(methods['agent.run'].safeParse({input:'x'}).success).toBe(false);
  expect(methods['agent.run'].safeParse({agentId:'n',input:'x'}).success).toBe(true);
  expect(methods['agent.run'].safeParse({agentId:'n',input:'x',tools:['foo']}).success).toBe(false);
  expect(methods['agent.run'].safeParse({input:'x',providers:[],sessionId:'other'}).success).toBe(false);
  expect(outgoing.safeParse({type:'call',scope:'x',id:'x',method:'plugin.install',input:{}}).success).toBe(false);
  expect(methods['plugin.get'].safeParse({scope:'a',scopeId:'',key:'x',ownerId:'x'}).success).toBe(false);
});
it('matches role and groups and skips conflicting replacements',()=>{
  const rule={name:'one',description:'match',roles:['assistant' as const],pattern:'hi (.+)',id:'one',replacement:{type:'component' as const,component:'Card'}};
  expect(matchMessage('hi Bob','assistant',[rule,{...rule,id:'two'}])).toMatchObject([{groups:['Bob'],ruleId:'one'}]);
  expect(matchMessage('hi Bob','user',[rule])).toEqual([]);
});

async function activeFrame(){
  const {state}=await import('./state.js');
  const page:RunPage={items:[],activeRunId:null,tipEntryId:null,nextCursor:'earlier',hasMore:true};
  const message={id:'u',timestamp:1,content:'hello',role:'user',status:'complete'} as const;
  const data={sessionId:'s',threadId:'main',runId:'new',timestamp:1,model:null,provider:null};
  const history=reduce(page,{provider:null,event:'run.created',data:{...data,agentId:'n',tipEntryId:'u',messages:[message]}},()=>{});
  const invoke=vi.fn().mockResolvedValue(history.items[0]);
  const frame=state({kind:'session',layout:'fill',api:'/',locale:'en',layouts:[],history,draft:{text:'',revision:0},
    stage:{view:{sessionId:'s',title:null,world:null,effectiveAgentId:'n',threadId:'main',ui:[],effectiveUI:{slots:[],messageRules:[]},
      runtimeConfig:{ui:{slots:[],messageRules:[],messageRuleOrder:[]},storyAfterExpanded:true,storyRunAsideExpanded:false,
        agentId:'n',apiModelConfigId:null,thinkingLevel:null,fontSize:16}}}},
    {send:()=>{},invoke});
  return {...frame,invoke,data,history};
}

it('delivers state and execution events without treating their run IDs as history changes',async()=>{
  const {runtime,notify,invoke,history}=await activeFrame();
  const observed:string[]=[];
  runtime.subscribe(e=>observed.push(e.event));
  const session=runtime.session();
  const target={threadId:'main',runId:'old'};
  const execution={executionId:'x',sessionId:'s',caller:{type:'platform'},timestamp:4};
  notify({provider:null,event:'state.changed',data:{...target,scope:'run',path:'hp',value:10}});
  notify({provider:null,event:'agent.started',data:{...execution,mode:'complete',agentId:null}});
  notify({provider:null,event:'agent.finished',data:{...execution,mode:'complete',agentId:null,status:'completed'}});
  notify({provider:null,event:'agent.finished',data:{...execution,...target,mode:'run',agentId:'n',status:'completed',executionId:'old'}});
  expect(observed).toEqual(['state.changed','agent.started','agent.finished','agent.finished']);
  expect(invoke).not.toHaveBeenCalled();
  expect(runtime.history()).toBe(history);
  expect(runtime.session()).toBe(session);
  expect(runtime.read().latestRunId).toBe('new');
});

it('rechecks a failed settlement and distinguishes a pending record from actual completion',async()=>{
  const {runtime,notify,invoke,data}=await activeFrame();
  notify({provider:null,event:'run.settlement_failed',data:{sessionId:'s',threadId:'main',runId:'new',errorCode:'SETTLEMENT_FAILED'}});
  expect(invoke).toHaveBeenCalledWith('platform','runs.get',{threadId:'main',runId:'new'});
  await invoke.mock.results[0]!.value;
  expect(runtime.session()?.thread.status).toBe('unknown');
  expect(runtime.history().items[0]?.status).toBe('running');
  notify({provider:null,event:'run.settled',data:{...data,status:'stopped',stopReason:'cancelled',tipEntryId:'u',savedMessageIds:['u']}});
  expect(runtime.session()?.thread).toMatchObject({status:'idle',activeRunId:null});
  expect(runtime.history().items[0]).toMatchObject({status:'stopped',stopReason:'cancelled'});
});

it.each(['receipt','SSE','receipt only','SSE only'])('applies deletion once with %s first, ignoring late reads and events after replacement',async order=>{
  const {state}=await import('./state.js');
  let resolve!:(v:unknown)=>void;
  const promise=new Promise<unknown>(done=>{resolve=done;});
  const view=readView({sessionId:'s',title:null,runtimeConfig:{ui:{slots:[],messageRules:[],messageRuleOrder:[]},observationEnabled:false,
    storyAfterExpanded:true,storyRunAsideExpanded:false,agentId:'n',apiModelConfigId:null,thinkingLevel:null,fontSize:16},effectiveAgentId:'n',world:null},'s');
  const page:RunPage={items:[],activeRunId:null,tipEntryId:null,nextCursor:'earlier',hasMore:true};
  const message={id:'u',timestamp:1,content:'hello',role:'user',status:'complete'} as const;
  const data={sessionId:'s',threadId:'main',runId:'r',timestamp:1,agentId:'n',model:null,provider:null,tipEntryId:'u',messages:[message]} as const;
  const initial=reduce(page,{provider:null,event:'run.created',data},()=>{});
  const deleted={sessionId:'s',threadId:'main',deletedRunId:'r',tipEntryId:null,latestRunId:null,timestamp:3};
  const store=state({kind:'session',layout:'fill',api:'/',locale:'en',stage:{view:{...view,threadId:'main',ui:[],effectiveUI:{slots:[],messageRules:[]}}},layouts:[],history:initial,draft:{text:'keep',revision:0}},
    {send:()=>{},invoke:async<T>(_scope:string,method:string)=>{
      if(method==='runs.deleteTail')return deleted as T;
      await promise;
      return (method==='runs.query'?{...initial,nextCursor:null,hasMore:false}:initial.items[0]) as T;
    }});
  store.notify({provider:null,event:'run.settled',data:{sessionId:'s',threadId:'main',runId:'r',timestamp:2,model:null,provider:null,tipEntryId:'u',savedMessageIds:['u'],status:'completed',stopReason:null}});
  const earlier=store.runtime.earlier();
  const detail=store.details.load({threadId:'main',runId:'r',assistantEntryId:'a',resultEntryId:'tool',toolCallId:'1'},
    new AbortController().signal);
  store.notify({provider:{providerType:'plugin',providerId:'demo/test'},event:'run.deleted',data:{sessionId:'s',timestamp:2,payload:deleted}});
  expect(store.runtime.read().latestRunId).toBe('r');
  await expect(store.runtime.invoke('platform','runs.deleteTail',{threadId:'main',runId:'wrong'})).rejects.toMatchObject({uncertain:true});
  expect(store.runtime.read().latestRunId).toBe('r');
  const seen:unknown[]=[];
  store.runtime.subscribe(e=>{
    if(e.event==='run.deleted')seen.push([e.data,store.runtime.read().latestRunId,store.runtime.history().items.length]);
  });
  const notify=()=>store.notify({provider:null,event:'run.deleted',data:deleted});
  if(order.startsWith('SSE'))notify();
  if(order!=='SSE only'){
    await expect(store.runtime.invoke('platform','runs.deleteTail',{threadId:'main',runId:'r'})).resolves.toEqual(deleted);
  }
  expect(seen).toEqual([[deleted,null,0]]);
  expect(store.runtime.read().latestRunId).toBeNull();
  store.notify({provider:null,event:'run.created',data:{...data,runId:'new',tipEntryId:'v'}});
  if(order!=='receipt only'){notify();notify();}
  expect(seen).toHaveLength(1);
  const other={...deleted,threadId:'side',deletedRunId:'side-run'};
  for(let i=0;i<2;i++)store.notify({provider:null,event:'run.deleted',data:other});
  expect(seen).toEqual([[deleted,null,0],[other,'new',1]]);
  await expect(store.runtime.invoke('platform','runs.deleteTail',{threadId:'side',runId:'side-run'})).rejects.toMatchObject({uncertain:true});
  store.notify({provider:null,event:'run.created',data:data});
  resolve(null);
  await earlier;
  await expect(detail).rejects.toMatchObject({name:'AbortError'});
  expect(store.runtime.history().items.map(r=>r.id)).toEqual(['new']);
  expect(store.runtime.history().tipEntryId).toBe('v');
  expect(store.runtime.draft().text).toBe('keep');
});
