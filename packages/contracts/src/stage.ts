export type Json = null | boolean | number | string | readonly Json[] | JsonObject
export type JsonObject = { readonly [key: string]: Json }

import {z} from 'zod';
import {id} from './agent-ui.js';

export const slots=['header','sidebar.left','sidebar.right','story.after','story.run.aside','floating','composer.button'] as const;
export type StageSlot=typeof slots[number];
export const path=id.refine(s=>!s.includes('\\')&&!s.includes(':')&&!s.split('/').some(segment=>['','.','..'].includes(segment)));
export const component=z.strictObject({id,path});
const text=z.string().trim().min(1);
const label=z.union([text,z.strictObject({default:text,translations:z.partialRecord(z.enum(['zh-CN','en','ja']),text).optional()})]);
export function localize(value:z.infer<typeof label>,locale:string){
  return typeof value==='string'?value:value.translations?.[locale as 'zh-CN'|'en'|'ja']??value.default;
}
export const slot=z.strictObject({id,name:label,slot:z.enum(slots),component:id});
export const messageRule=z.strictObject({id,name:label,description:label,
  roles:z.array(z.enum(['user','assistant'])).min(1).refine(a=>new Set(a).size===a.length),
  pattern:z.string().min(1),flags:z.string().optional(),
  replacement:z.discriminatedUnion('type',[
    z.strictObject({type:z.literal('component'),component:id}),
    z.strictObject({type:z.literal('html'),text:z.string()}),
    z.strictObject({type:z.literal('markdown'),text:z.string()}),
  ]),
}).superRefine(({pattern,flags='g'},ctx)=>{
  if(!/^[gimsu]*$/.test(flags)||new Set(flags).size!==flags.length){
    ctx.addIssue({code:'custom',path:['flags'],message:'INVALID_FLAGS'});return;
  }
  try{new RegExp(pattern,flags);}catch{ctx.addIssue({code:'custom',path:['pattern'],message:'INVALID_PATTERN'});}
});
export type ComponentDeclaration=z.infer<typeof component>;
export type SlotDeclaration=z.infer<typeof slot>;
export type MessageRule=z.infer<typeof messageRule>;
export type ComponentSource=Readonly<{id:string;path:string;files:Readonly<Record<string,string>>}>;
export function uniqueIds(rows:readonly {id:string}[],ctx:z.RefinementCtx){
  const seen=new Set<string>();
  rows.forEach(({id},i)=>{
    if(seen.has(id))ctx.addIssue({code:'custom',path:[i,'id'],message:'DUPLICATE_UI_ID'});
    seen.add(id);
  });
}
export const contributions={slots:z.array(slot).superRefine(uniqueIds),messageRules:z.array(messageRule).superRefine(uniqueIds)};
export function references(components:ComponentDeclaration[],items:SlotDeclaration[],rules:MessageRule[],ctx:z.RefinementCtx,
  ruleKey='messageRules'){
  const ids=new Set(components.map(c=>c.id));
  function check(value:string,path:(string|number)[]){
    if(!ids.has(value))ctx.addIssue({code:'custom',path,message:'UNKNOWN_COMPONENT'});
  }
  items.forEach((s,i)=>check(s.component,['slots',i,'component']));
  rules.forEach(({replacement:r},i)=>{if(r.type==='component')check(r.component,[ruleKey,i,'replacement','component']);});
}
import {providerRef,providerKey,type ProviderRef} from './plugin.js';
import type {Selection} from './session.js';

export {providerRef};
export const uiSchema=providerRef.safeExtend({name:text,version:id,components:z.array(component).superRefine(uniqueIds),
  ...contributions,style:z.string().optional()}).superRefine((d,ctx)=>references(d.components,d.slots,d.messageRules,ctx));
export const directory=z.array(uiSchema).refine(rows=>new Set(rows.map(providerKey)).size===rows.length);
export const directoryReply=z.strictObject({ui:directory,uiErrors:z.array(z.discriminatedUnion('kind',[
  providerRef.safeExtend({kind:z.literal('style'),code:z.literal('STAGE_STYLE_FAILED')}),
  providerRef.safeExtend({kind:z.literal('source'),code:z.literal('UI_SOURCE_FAILED')}),
]))});
export type DirectoryItem=z.infer<typeof uiSchema>;
export type UIContribution=DirectoryItem;
export type Directory=readonly DirectoryItem[];
export type DirectoryReply={ui:Directory;uiErrors:z.infer<typeof directoryReply>['uiErrors']};
export type ComponentRequest=ProviderRef & {version:string;components:ComponentDeclaration[]};
export type ComponentReply=ComponentSource & {version:string;binding:ProviderRef & {token:string}};
export type Key=ProviderRef & {id:string};
export type EffectiveUI={slots:(Key & {enabled:boolean})[];messageRules:(Key & {enabled:boolean})[]};
export const keyOf=({providerType,providerId,id}:Key)=>JSON.stringify([providerType,providerId,id]);
export const identity=({providerType,providerId}:ProviderRef):ProviderRef=>({providerType,providerId});
export const indexDirectory=(ui:Directory)=>new Map(ui.map(item=>[providerKey(item),item]));

export function resolveUI(ui:Directory,selection:Selection):EffectiveUI{
  const disabledSlots=new Set(selection.slots.map(keyOf));
  const disabledRules=new Set(selection.messageRules.map(keyOf));
  const slots:EffectiveUI['slots']=[];
  const rules=new Map<string,EffectiveUI['messageRules'][number]>();
  for(const item of ui){
    const ref=identity(item);
    for(const {id} of item.slots){
      const key={...ref,id};
      slots.push({...key,enabled:!disabledSlots.has(keyOf(key))});
    }
    for(const {id} of item.messageRules){
      const key={...ref,id},name=keyOf(key);
      rules.set(name,{...key,enabled:!disabledRules.has(name)});
    }
  }
  const messageRules:EffectiveUI['messageRules']=[];
  for(const key of selection.messageRuleOrder){
    const name=keyOf(key),row=rules.get(name);
    if(row){messageRules.push(row);rules.delete(name);}
  }
  return {slots,messageRules:messageRules.concat([...rules.values()])};
}
export function orderedRules(ui:Directory,selected:readonly (Key&{enabled:boolean})[]){
  const rules=new Map<string,MessageRule>();
  for(const item of ui)for(const r of item.messageRules)rules.set(keyOf({...identity(item),id:r.id}),r);
  return selected.flatMap(row=>{
    const rule=rules.get(keyOf(row));
    return rule?[{...row,rule}]:[];
  });
}
export type BoundRule=ReturnType<typeof orderedRules>[number];
export const applicable=(rows:BoundRule[],role:'user'|'assistant')=>rows.filter(r=>r.enabled&&r.rule.roles.includes(role));
export const ruleLimit=100;
