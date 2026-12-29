import {it,expect} from 'vitest';
import {applyUI} from './ui-selection.js';
import {resolveUI,type Directory,type UIContribution} from '@sillyrealms/contracts/stage';

const key=(providerId:string,id='shared')=>({providerType:'world' as const,providerId,id});
const directory=(providerId:string,...ids:string[]):UIContribution=>({
  providerType:'world',providerId,name:'package',version:'1',components:[{id:'X',path:'X.tsx'}],
  slots:ids.map(id=>({id,name:id,slot:'floating',component:'X'})),
  messageRules:ids.map(id=>({id,name:id,description:id,roles:['assistant'],pattern:'x',replacement:{type:'markdown',text:'Y'}}))
});
const empty={slots:[],messageRules:[],messageRuleOrder:[]};
it('stores only disabled exceptions and keeps distinct slots for a shared component',()=>{
  const ui:Directory=[directory('a','main','aside'),directory('b','main')];
  const target=key('a','main');
  const next=applyUI(empty,{op:'slot.enabled',target,enabled:false},ui);
  expect(next).toEqual({...empty,slots:[{...target,enabled:false}]});
  expect(resolveUI(ui,next).slots.map(row=>row.enabled)).toEqual([false,true,true]);
  expect(applyUI(next,{op:'slot.enabled',target,enabled:true},ui)).toEqual(empty);
  expect(()=>applyUI(next,{op:'slot.enabled',target:key('a','unknown'),enabled:true},ui)).toThrow('CONFIG_CONFLICT');
});
it('preserves hidden positions and appends new declarations without mutating order',()=>{
  const saved={...empty,messageRuleOrder:[key('a'),key('b'),key('c')]};
  const ui=[directory('a','shared'),directory('c','shared'),directory('d','shared')];
  expect(resolveUI(ui,saved).messageRules.map(r=>r.providerId)).toEqual(['a','c','d']);
  const next=applyUI(saved,{op:'messageRules.order',order:[key('d'),key('a'),key('c')]},ui);
  expect(next.messageRuleOrder).toEqual([key('d'),key('b'),key('a'),key('c')]);
  expect(applyUI(next,{op:'messageRules.order',order:[]},ui)).toEqual(empty);
  expect(()=>applyUI(next,{op:'messageRules.order',order:[key('d')]},ui)).toThrow('CONFIG_CONFLICT');
});
it.each([50,500])('visits each of %i saved identities once per list',count=>{
  const ids=Array.from({length:count},(_,i)=>String(i));
  let reads=0;
  const rows=ids.map(id=>({providerType:'world' as const,providerId:'p',enabled:false as const,get id(){reads++;return id;}}));
  const result=resolveUI([directory('p',...ids)],{...empty,slots:rows,messageRules:rows});
  expect(reads).toBe(2*count);
  expect(result.messageRules).toHaveLength(count);
});
