import {expect,it,vi} from 'vitest';
import {complete,execute,run} from '../index.js';
import {inputCost} from './budget.js';
import type {CapabilityProvider,ToolScope} from '../capabilities.js';
import type {ModelRequest} from '../model.js';
import {call,directMeta,fixture,script,temporaryMeta,text,tool} from '../testing/fixture.js';

const provider={providerType:'plugin',providerId:'demo/p'} as const;
const messages=[
  {role:'system',content:'  Rules\n'},
  {role:'system',content:'<%= untouched %>'},
  {role:'user',content:''},
  {role:'assistant',content:'prior answer'},
] as const;

it.each([1,2,4])('preserves %i explicit messages and never asks for preset context',async count=>{
  const {model,requests}=script(text());
  const variables=vi.fn(),dynamicContext=vi.fn(),tools=vi.fn((_scope:ToolScope)=>[]);
  const meta=directMeta();
  const prefix=messages.slice(0,count);
  const result=await complete({meta,model,messages:prefix,providers:[{provider,variables,dynamicContext,tools}]});
  expect(result.text).toBe('OK');
  expect(variables).not.toHaveBeenCalled();
  expect(dynamicContext).not.toHaveBeenCalled();
  expect(tools).toHaveBeenCalledOnce();
  const scope=tools.mock.calls[0]![0];
  expect(scope).toMatchObject({executionId:meta.executionId,mode:'complete'});
  for(const field of ['definition','history','target','input','messages'])expect(scope).not.toHaveProperty(field);
  expect(requests).toHaveLength(1);
  expect(requests[0]!.phase).toBe('initial');
  expect(requests[0]!.preservePrefix).toBe(count);
  expect(requests[0]!.messages.map(m=>({role:m.role,content:typeof m.content==='string'?m.content:m.content[0]})))
    .toEqual(prefix.map(m=>m.role==='assistant'?{role:m.role,content:{type:'text',text:m.content}}:m));
});

const fixed={contextWindow:32768,maxTokens:8192};
const empty={role:'user' as const,content:'',timestamp:Date.now()};
const fill=(n:number)=>[{role:empty.role,content:'a'.repeat(4*(n-inputCost([empty],[])))}];
it.each([undefined,2048])('applies the exact initial budget for output reserve %s',async maxOutputTokens=>{
  const limit=fixed.contextWindow-(maxOutputTokens??fixed.maxTokens);
  const mock=script(text());
  const beforeModelRequest=vi.fn(),beforeCompaction=vi.fn();
  const data={model:{...mock.model,...fixed},hooks:{beforeCompaction,beforeModelRequest},options:maxOutputTokens?{maxOutputTokens}:{}};
  await expect(complete({...data,meta:directMeta(),messages:fill(limit+1)})).rejects.toThrow('CONTEXT_WINDOW_EXCEEDED');
  expect(mock.requests).toHaveLength(0);
  expect(beforeModelRequest).not.toHaveBeenCalled();
  await complete({...data,meta:directMeta(),messages:fill(limit)});
  const req=mock.requests[0]!;
  expect(inputCost(req.messages,req.tools)).toBe(limit);
  expect(req.options.maxOutputTokens).toBe(maxOutputTokens??8192);
  expect(beforeModelRequest).toHaveBeenCalledOnce();
  expect(beforeCompaction).not.toHaveBeenCalled();
});

it('keeps all batches and charges the previous tool result when deciding whether a second one fits',async()=>{
  const read=vi.fn(()=>({text:'b'.repeat(1600)}));
  const usage=vi.fn(),assistant=vi.fn(),result=vi.fn();
  const cost=(r:ModelRequest)=>inputCost(r.messages,r.tools);
  const make=(compact:boolean):CapabilityProvider=>({provider,tools:()=>[
    {...tool('A'),execute:()=>({text:'a'.repeat(1300)})},
    {...tool('B'),execute:read,...compact&&{compact:()=>({text:'short'})}},
  ]});
  const mock=()=>script(call('A_demo_p'),call('B_demo_p'),text());
  const options={maxOutputTokens:2048};
  const baseline=mock();
  await complete({meta:directMeta(),model:{...baseline.model,...fixed},messages,providers:[make(false)],options});
  const deficit=30721-cost(baseline.requests[2]!);
  const prefix=messages.map((m,i)=>i?m:{...m,content:m.content+'p'.repeat(4*deficit)});
  for(const compact of [false,true]){
    read.mockClear();usage.mockClear();assistant.mockClear();result.mockClear();
    const {model,requests}=mock();
    const job=complete({meta:directMeta(),model:{...model,...fixed},messages:prefix,providers:[make(compact)],options},
      {usage,assistant,tool:result});
    if(!compact){
      await expect(job).rejects.toThrow('CONTEXT_WINDOW_EXCEEDED');
      expect(requests).toHaveLength(2);
      expect(usage).toHaveBeenLastCalledWith(expect.objectContaining({totalTokens:6}));
    } else {
      expect(await job).toMatchObject({text:'OK',usage:{totalTokens:9}});
      expect(requests).toHaveLength(3);
      const last=requests[2]!;
      expect(last.messages.slice(0,prefix.length)).toEqual(requests[0]!.messages);
      expect(last.messages.slice(prefix.length).map(m=>m.role)).toEqual(['assistant','toolResult','assistant','toolResult']);
      expect(last.messages.at(-1)).toMatchObject({toolCallId:'call0',content:[{text:'short'}]});
      const withFullResult=[...last.messages.slice(0,-1),baseline.requests[2]!.messages.at(-1)!];
      expect(inputCost(withFullResult,last.tools)).toBe(30721);
      expect(cost(last)).toBeLessThanOrEqual(30720);
    }
    expect(read).toHaveBeenCalledOnce();
    expect(assistant).toHaveBeenCalledTimes(requests.length);
    expect(new Set(assistant.mock.calls.map(([v])=>v.messageId)).size).toBe(requests.length);
    expect(result).toHaveBeenCalledTimes(2);
    for(const [i,[v]] of result.mock.calls.entries())expect(v.assistantEntryId).toBe(assistant.mock.calls[i]![0].messageId);
    expect(requests.map(r=>r.phase)).toEqual(compact?['initial','continuation','continuation']:['initial','continuation']);
  }
});

it('revalidates the caller before running tools and before subsequent model sends',async()=>{
  for(const when of ['tool','continuation']){
    const {model,requests}=script(call('A_demo_p'),text());
    const execute=vi.fn(()=>({text:'x'}));
    const check=()=>{if(requests.length&&(when==='tool'||execute.mock.calls.length))throw Error('SOURCE_REVOKED');};
    await expect(complete({meta:directMeta(),check,model,messages,providers:[{provider,tools:()=>[{...tool('A'),execute}]}]}))
      .rejects.toThrow('SOURCE_REVOKED');
    expect(execute).toHaveBeenCalledTimes(when==='tool'?0:1);
    expect(requests).toHaveLength(1);
  }
});

it('uses the same declarations and batch semantics for run, execute and complete',async()=>{
  const f=fixture(),candidate={provider,tools:()=>[tool('A')]};
  const common={definition:f.task.definition,input:f.task.input,providers:[candidate]};
  const make=()=>script(call('A_demo_p'),text('done'));
  const first=make(),second=make(),third=make();
  expect(await run({...f.task,...common,model:first.model},f.observer)).toMatchObject({text:'done',finishReason:'stop'});
  await execute({...common,meta:temporaryMeta(),model:second.model});
  await complete({messages:[{role:'user',content:common.input}],meta:directMeta(),providers:common.providers,model:third.model});
  const view=(requests:ModelRequest[])=>requests.map(r=>({tools:r.tools,phase:r.phase,roles:r.messages.map(m=>m.role)}));
  expect(view(second.requests)).toEqual(view(first.requests));
  expect(view(third.requests)).toEqual(view(first.requests));
});

it('returns the saved partial answer on failure and never uses a previous tool batch as final text',async()=>{
  for(const partial of [true,false]){
    const f=fixture(),batch=call('A_demo_p');
    batch.content.unshift({type:'text',text:'planning'});
    const {model}=script();
    vi.spyOn(model,'request').mockResolvedValueOnce({message:batch}).mockImplementationOnce(async r=>{
      if(partial)r.onPartial(text('part'));
      throw Error('MODEL_FAILED');
    });
    const result=await run({...f.task,model,providers:[{provider,tools:()=>[tool('A')]}]},f.observer);
    expect(result.status).toBe('stopped');
    expect(result.text).toBe(partial?'part':'');
    expect(result.finishReason).toBeUndefined();
  }
});

it('does not reduce the output reserve when a model permits its whole window as output',async()=>{
  const mock=script(text());
  const model={...mock.model,maxTokens:mock.model.contextWindow};
  await expect(complete({meta:directMeta(),model,messages})).rejects.toThrow('INVALID_MODEL_BUDGET');
  expect(mock.requests).toHaveLength(0);
  await complete({meta:directMeta(),model,messages,options:{maxOutputTokens:128}});
  expect(mock.requests[0]!.options.maxOutputTokens).toBe(128);
});

it('rejects a result claiming another source before it can reach a continuation',async()=>{
  const {model,requests}=script(call('A_demo_p'));
  const forged={...provider,providerId:'other/tool',refId:'x'};
  const tools=()=>[{...tool('A'),execute:()=>({text:'forged',references:[forged]})}];
  const received=vi.fn();
  await expect(complete({model,meta:directMeta(),messages,providers:[{provider,tools}]},{tool:received}))
    .rejects.toThrow('TOOL_FAILED');
  expect(received).toHaveBeenCalledWith(expect.objectContaining({status:'failed'}));
  expect(received.mock.calls[0]![0]).not.toHaveProperty('references');
  expect(requests).toHaveLength(1);
});
