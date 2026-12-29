import {expect,it,vi} from 'vitest';
import {completionTasks} from './run-completed.js';
import type {CompletionSource} from './bind.js';

const identity={executionId:'first',agentId:'a',sessionId:'s',threadId:'main',timestamp:1,mode:'run' as const};
it('consumes a bound run and source once even if the completion is dispatched twice',async()=>{
  const scheduler=completionTasks({threads:{runData:()=>{
    const data={get:()=>null,set:(key:string,value:unknown)=>({key,value:String(value),version:1}),delete:()=>false};
    return {...data,withHistory:()=>({...data,check(){},page:()=>({items:[]})})};
  }}});
  const calls=vi.fn(async()=>({message:{role:'assistant' as const,stopReason:'stop' as const,content:[{type:'text' as const,text:'OK'}],timestamp:1}}));
  const source:CompletionSource={id:'demo/test',participant:{providerType:'plugin',providerId:'demo/test',name:'Test'},namespace:'plugin/demo/test',
    signal:new AbortController().signal,handle:(_,ctx)=>ctx.agent.complete({instruction:'inspect'})};
  const log=vi.spyOn(console,'error').mockImplementation(()=>{});
  const dispatch=()=>scheduler.dispatch([source,source],{...identity,runId:'first',userText:'test',assistantText:'reply'},null,{
    model:{id:'m',contextWindow:2000,maxTokens:100,reasoning:false,request:calls},
    messages:[],tools:[],limit:1000,options:{maxOutputTokens:100},assistantText:'reply'
  });
  dispatch();dispatch();
  await expect.poll(()=>calls.mock.calls.length).toBe(1);
  dispatch();
  await new Promise<void>(resolve=>setImmediate(resolve));
  await scheduler.close();
  expect(calls).toHaveBeenCalledTimes(1);
  expect(log).toHaveBeenCalledWith(expect.objectContaining({id:'demo/test',code:'AGENT_CALL_LIMIT_EXCEEDED'}));
  log.mockRestore();
});
