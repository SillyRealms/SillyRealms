import {expect,it,vi} from 'vitest';
import {execute,run} from '../execute.js';
import type {ContextContribution,CapabilityProvider} from '../capabilities.js';
import type {HistoryEntry} from '../history.js';
import {definition,fixture,old,script,text,temporaryMeta} from '../testing/fixture.js';

const A={providerType:'world',providerId:'A'} as const,B={providerType:'world',providerId:'B'} as const;
const saved:HistoryEntry={type:'context',provider:A,entryId:'saved',seq:1,runId:'old',
  payload:{key:'x',title:'Old',message:{role:'user',content:'previous',timestamp:1}}};
const candidate={key:'x',title:'Changed',detail:'not part of the prompt',content:'new',retention:'history',dedup:true} as const;
const preset=definition;
it('deduplicates before budget using only committed identities, including temporary candidates',async()=>{
  const f=fixture([[saved,old(2,1)]]);
  const keys=vi.spyOn(f.task.history.reader,'seen');
  const mock=script(text());
  await run({...f.task,definition:preset,model:mock.model,providers:[
    {provider:A,dynamicContext:()=>[candidate,{...candidate,retention:'temporary'},{...candidate,dedup:false,content:'direct'},
      {...candidate,key:'X',content:'case'}]},
    {provider:B,dynamicContext:()=>[candidate]},
  ]},f.observer);
  expect(keys).toHaveBeenCalledTimes(4);
  expect(mock.requests[0]?.messages.map(m=>m.content)).toEqual(['previous','x','direct','case','new',f.task.input]);
  expect(f.admissions[0]?.contexts.map(c=>[c.provider.providerId,c.payload.key])).toEqual([['A','x'],['A','X'],['B','x']]);
});

it('preserves successful empty context writes and does not charge skipped mandatory content',async()=>{
  const f=fixture([[saved,old(2,1)]]);
  const mock=script(text());
  await run({...f.task,definition:preset,model:mock.model,providers:[
    {provider:A,dynamicContext:()=>[{...candidate,content:'x'.repeat(20000)}]},
  ]},f.observer);
  expect(mock.requests).toHaveLength(1);
  expect(f.admissions[0]).toMatchObject({contextProviders:[A],contexts:[]});
});

it('does not mark siblings as seen or query identities for direct-only providers',async()=>{
  const f=fixture();
  const keys=vi.spyOn(f.task.history.reader,'seen');
  for(const dedup of [false,true]){
    const mock=script(text());
    const row={...candidate,dedup};
    await execute({meta:temporaryMeta('one'),input:f.task.input,history:f.task.history,definition:preset,model:mock.model,providers:[
      {provider:A,dynamicContext:()=>[{...row,retention:'temporary',dedup:false},row,row]},
    ]});
    expect(mock.requests[0]?.messages.map(m=>m.content)).toEqual(['new','new','new',f.task.input]);
    expect(keys).toHaveBeenCalledTimes(dedup?2:0);
  }
});

it.each([{title:' '},{key:' bad'},{detail:7},{detail:null},{ext_data:{}},{display:{}},{providerId:'B'}])(
  'rejects invalid contribution batches %o without affecting other providers',async invalid=>{
    const f=fixture();
    const bad:CapabilityProvider={provider:A,dynamicContext:()=>[candidate,{...candidate,...invalid} as ContextContribution]};
    await expect(run({...f.task,definition:preset,model:script(text()).model,providers:[bad,
      {provider:B,dynamicContext:()=>[{...candidate,detail:' '}]}]},f.observer)).rejects.toThrow();
    expect(f.admissions).toHaveLength(0);
  });
