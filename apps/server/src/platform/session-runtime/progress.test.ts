import {expect,it,vi} from 'vitest';
import {progress} from './progress.js';

it('keeps the formal tool batch observable when the request listener fails or disconnects',()=>{
  const connection=new AbortController();
  const receive=vi.fn().mockImplementationOnce(()=>{throw Error('DISCONNECTED');});
  const broadcast=vi.fn();
  const observer=progress({progress:receive},connection.signal,{bound:new Map()},
    {usage:vi.fn(),finished:vi.fn()},broadcast);
  const toolRef={builtin:true,name:'lookup'} as const;
  observer.assistant!({messageId:'a',status:'complete',seq:42,
    message:{role:'assistant',timestamp:1,stopReason:'toolUse',content:[{type:'toolCall',id:'t',name:'lookup',arguments:{}}]},
    calls:[{id:'t',modelName:'lookup',toolRef}]});
  connection.abort();
  observer.tool!({assistantEntryId:'a',order:0,toolRef,status:'success',resultEntryId:'r',
    message:{role:'toolResult',toolCallId:'t',toolName:'lookup',timestamp:2,isError:false,content:[]}});
  expect(receive.mock.calls.map(([event])=>event)).toEqual(['agent.delta','agent.tool']);
  expect(broadcast.mock.calls).toMatchObject([
    ['run.delta',{messageId:'a'}],
    ['run.tool',{tool:{status:'running',assistantSeq:42}}],
    ['run.tool',{tool:{status:'success',assistantSeq:42,resultEntryId:'r'}}],
  ]);
});
