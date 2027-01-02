import {it,expect} from 'vitest';
import type {Invoke} from '@sillyrealms/contracts/frame';
import type {ToolDetail} from '@sillyrealms/contracts/session-events';
import {toolDetails} from './tool-detail.js';

it('shares a pending read, ignores late results and invalidates only the deleted run',async()=>{
  const requests:{signal:AbortSignal;complete:()=>void}[]=[];
  const value:ToolDetail={toolCallId:'same',content:[{type:'text',text:'result'}],arguments:{},
    provider:{providerType:'plugin',providerId:'demo/test',toolName:'note',data:null}};
  const invoke:Invoke<AbortSignal>=<T>(...args:Parameters<Invoke<AbortSignal>>)=>new Promise<T>(resolve=>{
    requests.push({signal:args[3]!.signal!,complete:()=>resolve(value as T)});
  });
  const reader=toolDetails(invoke);
  const target={threadId:'main',runId:'one',assistantEntryId:'a',resultEntryId:'b',toolCallId:'same'};
  const first=new AbortController();
  const cancelled=reader.load(target,first.signal);
  expect(reader.load(target,first.signal)).toBe(cancelled);
  first.abort();
  expect(requests[0]!.signal.aborted).toBe(true);
  const next=new AbortController();
  const current=reader.load(target,next.signal);
  requests[0]!.complete();
  await expect(cancelled).rejects.toMatchObject({name:'AbortError'});
  expect(reader.load(target,next.signal)).toBe(current);
  requests[1]!.complete();
  expect(await current).toEqual(value);
  const second={...target,runId:'two',assistantEntryId:'c',resultEntryId:'d'};
  const another=reader.load(second,next.signal);
  requests[2]!.complete();
  await another;
  reader.clear('one');
  expect(await reader.load(second,next.signal)).toEqual(value);
  const reloaded=reader.load(target,next.signal);
  expect(requests).toHaveLength(4);
  reader.clear();
  expect(requests[3]!.signal.aborted).toBe(true);
  requests[3]!.complete();
  await expect(reloaded).rejects.toMatchObject({name:'AbortError'});
});
