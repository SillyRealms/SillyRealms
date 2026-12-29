import type {Selection,UIChange} from '@sillyrealms/contracts/session';
import {keyOf,resolveUI,type Directory} from '@sillyrealms/contracts/stage';

export function applyUI(current:Selection,change:UIChange,ui:Directory):Selection{
  const available=resolveUI(ui,current);
  if(change.op==='messageRules.order'){
    if(!change.order.length)return {...current,messageRuleOrder:[]};
    const keys=new Set(available.messageRules.map(keyOf));
    if(keys.size!==change.order.length||change.order.some(row=>!keys.has(keyOf(row))))throw Error('CONFIG_CONFLICT');
    let i=0;
    const order=current.messageRuleOrder.map(row=>keys.has(keyOf(row))?change.order[i++]!:row);
    return {...current,messageRuleOrder:order.concat(change.order.slice(i))};
  }
  const field=change.op==='slot.enabled'?'slots':'messageRules';
  const key=keyOf(change.target);
  if(!available[field].some(row=>keyOf(row)===key))throw Error('CONFIG_CONFLICT');
  const rows=current[field];
  if(change.enabled)return {...current,[field]:rows.filter(row=>keyOf(row)!==key)};
  if(rows.some(row=>keyOf(row)===key))return current;
  return {...current,[field]:[...rows,{...change.target,enabled:false}]};
}
