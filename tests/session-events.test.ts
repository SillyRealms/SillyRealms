import {test,expect} from 'vitest';
import {readSessionEvent} from '@sillyrealms/contracts/session-events';

test('strict event dictionary, target and media namespace',()=>{
  const sessionId='s',threadId='main',runId='r',timestamp=4;
  const thread={sessionId,threadId};
  const run={...thread,runId,timestamp,model:null,provider:null};
  const message={id:'m',role:'user',timestamp,status:'complete',content:'我'};
  const tool={afterMessageId:'m',assistantEntryId:'m',toolCallId:'c',assistantSeq:3,order:0,label:'read'};
  const media={sessionId,invocationId:'i',componentId:'v',seq:1,timestamp};
  const saved={...run,tipEntryId:'m',savedMessageIds:['m']};
  const execution={...thread,executionId:'exec',timestamp,caller:{type:'platform'},mode:'run',agentId:'story'};
  const entries:Record<string,object>={
    'session.configuration.updated':{sessionId},'thread.created':thread,'thread.deleted':thread,
    'agent.started':execution,'agent.finished':{...execution,status:'completed',runId},
    'run.deleted':{...thread,deletedRunId:runId,latestRunId:null,tipEntryId:null,timestamp},
    'run.created':{...run,agentId:'story',tipEntryId:'m',messages:[message]},
    'run.compacting':run,'run.compacted':{...run,entryId:'x'},
    'run.delta':{...run,messageId:'m',offset:0,status:'streaming',reasoningOffset:0,
      messages:[{role:'assistant',delta:{content:'我',reasoning_content:'思考'}}]},
    'run.tool':{...run,tool:{...tool,status:'success',resultEntryId:'k'}},
    'run.usage':{...run,usage:{inputTokens:2,outputTokens:3,cacheReadTokens:0,cacheWriteTokens:0,totalTokens:5,complete:true}},
    'run.settled':{...saved,status:'completed',stopReason:null},
    'state.changed':{scope:'global',path:'x',value:null},'run.settlement_failed':{...thread,runId,errorCode:'SETTLEMENT_FAILED'},
  };
  const phases:Record<string,object>={};
  for(const op of ['image','tts'])Object.assign(phases,{
    [op+'.created']:media,[op+'.persisted']:{...media,assets:['a']},
    [op+'.stopped']:{...media,code:'CANCELLED',reason:'cancelled'},
    [op+'.completed']:{...media,result:op==='image'?{images:['a']}:{audio:'a'}},
  });
  for(const [event,data] of Object.entries(phases)){
    const notice={provider:{providerType:'plugin',providerId:'a/b'},event,data};
    expect(readSessionEvent(notice,sessionId)).toEqual(notice);
    for(const provider of ['world','platform','other/plugin'])
      expect(()=>readSessionEvent({...notice,provider},sessionId)).toThrow();
    expect(()=>readSessionEvent(notice,'other')).toThrow();
    const world={provider:{providerType:'world',providerId:'demo'},event,data};
    expect(readSessionEvent(world,sessionId)).toEqual(world);
    expect(()=>readSessionEvent({...world,provider:'a/b'},sessionId)).toThrow();
    for(const field of Object.keys(data)){
      const broken={...data} as Record<string,unknown>;
      delete broken[field];
      expect(()=>readSessionEvent({...notice,data:broken},sessionId),event+' '+field).toThrow();
    }
  }
  for(const [name,value] of Object.entries(entries)){
    expect(readSessionEvent({provider:null,event:name,data:JSON.parse(JSON.stringify(value))},sessionId)).toEqual({provider:null,event:name,data:value});
    expect(()=>readSessionEvent({provider:null,event:name,data:{...value,sessionId:'other'}},sessionId)).toThrow();
    for(const field of Object.keys(value)){
      const broken={...value} as Record<string,unknown>;
      delete broken[field];
      expect(()=>readSessionEvent({provider:null,event:name,data:broken},sessionId),name+' '+field).toThrow();
    }
  }
  expect(()=>readSessionEvent({provider:null,event:'world.tts.created',data:media},sessionId)).toThrow();
  const read=(event:string,data:unknown)=>readSessionEvent({provider:null,event,data},sessionId);
  expect(()=>read('run.tool',{...run,tool:{...tool,status:'success',resultEntryId:'k',summary:'unexpected'}})).toThrow();
  expect(()=>read('run.compacted',{...run,entryId:null})).toThrow();
  expect(read('run.settled',{...saved,status:'stopped',stopReason:'cancelled'})).toMatchObject({data:{status:'stopped'}});
  for(const bad of [{status:'completed',stopReason:'length'},{status:'stopped',stopReason:null},{status:'stopped',stopReason:''}])
    expect(()=>read('run.settled',{...saved,...bad})).toThrow();
  for(const event of ['session.created','run.summarizing','run.summarized','run.completed','run.stopped','storage.error','agent.delta'])
    expect(()=>read(event,saved)).toThrow('UNKNOWN_EVENT');
});

test('limits session execution notifications to public, mode-specific fields',()=>{
  const base={sessionId:'s',executionId:'e',timestamp:1,caller:{type:'plugin',id:'demo/test',componentId:'cmd'}};
  const direct={...base,mode:'complete',agentId:null};
  const temporary={...base,mode:'execute',threadId:'main',agentId:'narrative'};
  const formal={...temporary,mode:'run'};
  const read=(event:string,data:object)=>readSessionEvent({event,provider:null,data},'s');
  for(const data of [direct,temporary,formal]){
    expect(read('agent.started',data)).toMatchObject({data});
    for(const status of ['cancelled','failed'])expect(read('agent.finished',{...data,status})).toMatchObject({data:{status}});
    for(const privateField of [{tag:'hidden'},{text:'output'},{userText:'input'},{caller:{...base.caller,instance:'token'}}]){
      expect(()=>read('agent.started',{...data,...privateField})).toThrow();
      expect(()=>read('agent.finished',{...data,status:'failed',...privateField})).toThrow();
    }
    expect(()=>read('agent.started',{...data,runId:'r'})).toThrow();
  }
  expect(()=>read('agent.started',{...direct,threadId:'main'})).toThrow();
  for(const data of [direct,temporary]){
    expect(read('agent.finished',{...data,status:'completed'})).toMatchObject({data});
    expect(()=>read('agent.finished',{...data,status:'completed',runId:'r'})).toThrow();
  }
});

test('binds extensions by source and session without guessing the schema from the name',()=>{
  const data={sessionId:'s',threadId:'main',runId:'r',timestamp:10,payload:{version:2,provider:null,sessionId:'other'}};
  const valid={provider:{providerType:'plugin',providerId:'demo/test'},event:'state.changed',data};
  for(const providerId of ['demo/test','another/quest']){
    for(const event of ['state.changed','session.deleted','trace.changed','run.settled','agent.finished','image.created','my-quest.step_2']){
      const notice={provider:{providerType:'plugin',providerId},event,data};
      expect(readSessionEvent(notice,'s')).toEqual(notice);
    }
  }
  const state={scope:'session',path:'money',value:4};
  for(const bad of [
    {event:valid.event,data:state},{event:valid.event,data},{...valid,provider:null},{...valid,data:state},
    {...valid,sessionId:'s'},...['',null,'demo','world','platform/','a/b/c','World','demo/a\n'].map(provider=>({...valid,provider})),
    ...['','a/b','a.b/c','.a','a.','a..b','A','a\nb','a\n','a/b.image.completed'].map(event=>({...valid,event})),
    ...[{sessionId:'other'},{sessionId:undefined},{threadId:undefined},{runId:''},{timestamp:-1},{payload:[]},{payload:null},
      {payload:{bad:Infinity}},{provider:null}].map(patch=>({...valid,data:{...data,...patch}}))
  ])expect(()=>readSessionEvent(bad,'s')).toThrow();
  expect(()=>readSessionEvent(valid,'other')).toThrow();
  expect(()=>readSessionEvent({provider:null,event:'a/b.image.completed',data},'s')).toThrow();
});
