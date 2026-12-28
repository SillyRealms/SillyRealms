import {expect,it,vi} from 'vitest';
import {execute,run} from '../execute.js';
import type {ContextContribution,CapabilityProvider} from '../provider.js';
import type {HistoryEntry} from '../history.js';
import {definition,fixture,old,script,text} from '../testing/fixture.js';

const saved:HistoryEntry={type:'context',role:'A',entryId:'saved',seq:1,runId:'old',
  payload:{key:'x',title:'Old',message:{role:'user',content:'previous',timestamp:1}}};
const candidate={key:'x',title:'Changed',detail:'not part of the prompt',content:'new',retention:'history',dedup:true} as const;
const preset={...definition,providers:['A','B']};
it('deduplicates before budget using only committed identities, including temporary candidates',async()=>{
  const f=fixture([[saved,old(2,1)]]);
  const keys=vi.spyOn(f.task.history,'contextIdentities');
  const mock=script(text());
  const acceptContext=vi.fn(()=>true);
  await run({...f.task,definition:preset,model:mock.model,providers:[
    {id:'A',context:()=>[candidate,{...candidate,retention:'temporary'},{...candidate,dedup:false,content:'direct'},
      {...candidate,key:'X',content:'case'}],acceptContext},
    {id:'B',context:()=>[candidate]},
  ]},f.observer);
  expect(keys).toHaveBeenCalledOnce();
  expect(acceptContext.mock.calls).toEqual([[2,true],[3,true]]);
  expect(mock.requests[0]?.messages.map(m=>m.content)).toEqual(['previous','x','direct','case','new',f.task.input]);
  expect(f.admissions[0]?.contexts.map(c=>[c.role,c.payload.key])).toEqual([['A','x'],['A','X'],['B','x']]);
});

it('preserves successful empty context writes and does not charge skipped mandatory content',async()=>{
  const f=fixture([[saved,old(2,1)]]);
  const mock=script(text());
  await run({...f.task,definition:preset,model:mock.model,providers:[
    {id:'A',context:()=>[{...candidate,content:'x'.repeat(20000)}]},
  ]},f.observer);
  expect(mock.requests).toHaveLength(1);
  expect(f.admissions[0]).toMatchObject({contextProviders:['A'],contexts:[]});
});

it('does not mark siblings as seen or query identities for direct-only providers',async()=>{
  const f=fixture();
  const keys=vi.spyOn(f.task.history,'contextIdentities');
  for(const dedup of [false,true]){
    const mock=script(text());
    const row={...candidate,dedup};
    await execute({input:f.task.input,history:f.task.history,definition:preset,model:mock.model,providers:[
      {id:'A',context:()=>[{...row,retention:'temporary',dedup:false},row,row]},
    ]});
    expect(mock.requests[0]?.messages.map(m=>m.content)).toEqual(['new','new','new',f.task.input]);
    expect(keys).toHaveBeenCalledTimes(dedup?1:0);
  }
});

it.each([{title:' '},{key:' bad'},{detail:7},{detail:null},{ext_data:{}},{display:{}},{providerId:'B'}])(
  'rejects invalid contribution batches %o without affecting other providers',async invalid=>{
    const f=fixture();
    const bad:CapabilityProvider={id:'A',context:()=>[candidate,{...candidate,...invalid} as ContextContribution]};
    await run({...f.task,definition:preset,model:script(text()).model,providers:[bad,
      {id:'B',context:()=>[{...candidate,detail:' '}]}]},f.observer);
    expect(f.admissions[0]?.contextProviders).toEqual(['B']);
    expect(f.admissions[0]?.contexts[0]?.payload).not.toHaveProperty('detail');
  });
