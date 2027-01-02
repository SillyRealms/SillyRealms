import {it,expect} from 'vitest';
import * as sdk from '@sillyrealms/sdk';
import {loader} from './loader.js';

it('exports the same public controls by name and on SR without mounting a Frame',()=>{
  for(const name of ['Button','IconButton','RowButton','Field','Input','Textarea','Select','Switch',
    'Range','Panel','Badge','Loading','InfoHelp','Tabs','Checkbox','Alert'] as const){
    expect(typeof sdk[name]).toBe('function');
    expect(sdk.SR[name]).toBe(sdk[name]);
  }
  const state:sdk.Field={path:'hp',value:5};
  expect(state.path).toBe('hp');
});

it('exposes the 17 component hooks and rejects removed imports before running a module',async()=>{
  expect(Object.keys(sdk).filter(k=>k.startsWith('useSR')).sort()).toEqual([
    'Session','World','State','SessionEvents','RunAPI','ThreadAPI','StateAPI','AgentAPI','ModelConfigAPI',
    'CapabilityAPI','AssetAPI','Plugin','Command','Composer','UI','UIState','Locale',
  ].map(s=>'useSR'+s).sort());
  await expect(loader().load({id:'Old',path:'Old',flat:true,scope:'a',providerId:'a/b',providerType:'plugin',
    files:{Old:"import {useSRAgent} from '@sillyrealms/sdk'; export default ()=>useSRAgent();"}},[])).rejects.toThrow('UNKNOWN_SDK_EXPORT useSRAgent');
});

// Compile these calls without mounting React. Every negative assertion must stay illegal.
export function useContractProbe(){
  const session=sdk.useSRSession(),reader=sdk.useSRRunAPI({sessionId:'target'});
  const api=sdk.useSRRunAPI(),agent=sdk.useSRAgentAPI();
  const state=sdk.useSRStateAPI();
  const latest:Promise<sdk.RunSnapshot|null>=state.latestRunSnapshot();
  void latest.then(snapshot=>snapshot&&state.previousRunSnapshot({threadId:snapshot.threadId,runId:snapshot.runId}));
  // @ts-expect-error A previous snapshot needs a specific anchor.
  void state.previousRunSnapshot({});
  // @ts-expect-error Snapshot reads cannot target another session.
  void state.latestRunSnapshot({sessionId:'other'});
  void agent.run({agentId:'story',input:'next',tag:'story'},{onAccepted:id=>id.trim(),onEvent(e){
    if(e.event==='agent.compacted')e.data.entryId.trim();
    if(e.event==='agent.tool'&&e.data.tool.status!=='running')e.data.tool.resultEntryId.trim();
  }});
  void agent.execute({agentId:'story',input:'review',tag:'review'},{onEvent(e){
    if(e.event==='agent.tool'&&e.data.tool.status!=='running'){
      // @ts-expect-error Temporary tool results have no persisted entry.
      void e.data.tool.resultEntryId;
    }
  }});
  const plugins=['demo/test'] as const;
  void agent.complete({options:{maxOutputTokens:128},messages:[{role:'system',content:'only facts'}],tag:'facts',plugins},{onEvent(e){
    const phase:'agent.delta'|'agent.tool'|'agent.usage'=e.event;
    void phase;
  }});
  sdk.useSRSessionEvents().subscribe(['agent.started','agent.finished','run.settled'],e=>{
    if(e.event==='run.settled'){
      if(e.data.status==='stopped')e.data.stopReason.trim();
      return;
    }
    if(e.event==='agent.finished'&&e.data.mode==='run'&&e.data.status==='completed')e.data.runId.trim();
    // @ts-expect-error Session events exclude the caller's private tag.
    void e.data.tag;
  });
  // @ts-expect-error Direct completion takes a message sequence and no thread.
  void agent.complete({options:{maxOutputTokens:128},messages:[{role:'user',content:'facts'}],threadId:'main'});
  // @ts-expect-error A text input alone cannot express the direct message sequence.
  void agent.complete({input:'facts'});
  // @ts-expect-error Only direct completion can override the list of plugins.
  void agent.execute({agentId:'story',input:'review',plugins});
  // @ts-expect-error The host sets trusted caller metadata.
  void agent.run({agentId:'story',input:'story',caller:{type:'platform'}});
  void reader.queryData({key:'key'});
  void api.deleteTail({runId:'latest'});
  // @ts-expect-error run targets are explicit
  void api.deleteTail({});
  // @ts-expect-error Settings cannot read the story
  void reader.query();
  // @ts-expect-error Settings cannot mutate RunData
  void reader.setData({runId:'r',key:'k',value:1});
  // @ts-expect-error no aggregated services
  void session.state;
  // @ts-expect-error a preset may be missing
  const agentId:string=session.runtimeConfig.agentId;
  // @ts-expect-error deeply readonly
  session.thread.status='idle';
  // @ts-expect-error arrays are immutable
  session.runtimeConfig.ui.messageRules.pop();
  // @ts-expect-error element attributes are immutable
  session.runtimeConfig.ui.slots[0]!.enabled=true;
  // @ts-expect-error element positions are immutable
  session.runtimeConfig.ui.messageRuleOrder[0]=session.runtimeConfig.ui.messageRuleOrder[1]!;
  sdk.useSRCommand({id:'probe',title:agentId,execute(call){
    // @ts-expect-error command services come from hooks
    void call.session;
  }});
}

it('publishes separate immutable session and world snapshots and projects preset existence only',async()=>{
  const {state}=await import('./state.js');
  const source={providerType:'plugin' as const,providerId:'example/probe',id:'item'};
  const choice={...source,enabled:false as const};
  const stage:import('@sillyrealms/contracts/frame').StageUpdate={view:{
    sessionId:'sid',title:null,effectiveAgentId:null,threadId:'side',ui:[],effectiveUI:{slots:[],messageRules:[]},
    runtimeConfig:{agentId:'saved',apiModelConfigId:null,thinkingLevel:null,fontSize:16,storyAfterExpanded:true,storyRunAsideExpanded:false,
      ui:{slots:[choice],messageRules:[{...choice}],messageRuleOrder:[source]}},
    world:{worldId:'installed',id:'original',revision:1,specVersion:'1.0',name:'demo',
      userCharacterId:'user',openingId:'start',lorebook:[],resources:[],characters:[],tags:[],openings:[],
      publication:{authors:[],release:{version:'1',publishedAt:'',notes:''}}},
  }};
  const host=structuredClone(stage);
  const frame=state({kind:'session',layout:'fill',api:'',locale:'zh-CN',layouts:[],draft:{text:'',revision:0},stage,
    history:{items:[],nextCursor:null,hasMore:false,tipEntryId:null,activeRunId:null}},
    {send(){},invoke:async()=>{throw Error('unexpected request');}});
  const {runtime}=frame;
  let sessions=0,worlds=0;
  const offSession=runtime.watchSession(()=>sessions++),offWorld=runtime.watchWorld(()=>worlds++);
  const first=runtime.session()!,world=runtime.world();
  expect(first.thread).toEqual({id:'side',status:'idle',latestRunId:null,activeRunId:null});
  expect(first.runtimeConfig.agentId).toBeNull();
  expect(host.view.runtimeConfig.agentId).toBe('saved');
  for(const value of [first,first.thread,first.runtimeConfig,first.runtimeConfig.ui])expect(Object.isFrozen(value)).toBe(true);
  for(const array of Object.values(first.runtimeConfig.ui)){
    expect(Object.isFrozen(array)&&Object.isFrozen(array[0])).toBe(true);
    expect(Reflect.set(array,0,null)).toBe(false);
    expect(Reflect.set(array[0]!,'id','invalid')).toBe(false);
    expect(()=>Array.prototype.push.call(array,choice)).toThrow();
  }
  host.view.runtimeConfig={...host.view.runtimeConfig,storyAfterExpanded:false};
  frame.update(structuredClone(host));
  expect(runtime.session()).toBe(first);
  expect(runtime.world()).toBe(world);
  expect([sessions,worlds]).toEqual([0,0]);
  host.view={...host.view,effectiveAgentId:'saved'};
  frame.update(structuredClone(host));
  expect(runtime.session()?.runtimeConfig).toMatchObject({agentId:'saved',apiModelConfigId:null});
  expect([sessions,worlds]).toEqual([1,0]);
  host.view.world!.revision++;
  frame.update(structuredClone(host));
  expect([sessions,worlds]).toEqual([1,1]);
  expect(runtime.world()?.revision).toBe(2);
  offSession();offWorld();
  frame.disconnect();
  expect(runtime.session()?.thread.status).toBe('unknown');
  expect([sessions,worlds]).toEqual([1,1]);
});
