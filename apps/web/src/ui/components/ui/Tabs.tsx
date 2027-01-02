import {type KeyboardEvent} from 'react';
import {Button} from './Button.js';
import {useTabIndicator} from './useTabIndicator.js';

type Props={
  label:string;
  variant?:'underline'|'segmented';
  items:readonly {value:string;label:string;panelId:string;disabled?:boolean}[];
  value:string;
  onValueChange:(value:string)=>void;
};

function navigate(event:KeyboardEvent<HTMLDivElement>){
  if(event.altKey||event.ctrlKey||event.metaKey||event.nativeEvent.isComposing)return;
  const tabs=Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="tab"]:enabled'));
  const current=tabs.findIndex(tab=>tab===event.target);
  if(current<0)return;
  let next:number;
  switch(event.key){
    case 'Home': next=0;break;
    case 'End': next=tabs.length-1;break;
    case 'ArrowLeft': next=(current+tabs.length-1)%tabs.length;break;
    case 'ArrowRight': next=(current+1)%tabs.length;break;
    default: return;
  }
  event.preventDefault();
  tabs[next]?.focus();
}

export function Tabs({label,variant='underline',items,value,onValueChange}:Props){
  const list=useTabIndicator<HTMLDivElement>(value);
  const selected=items.findIndex(item=>item.value===value);
  const entry=selected>=0&&!items[selected]?.disabled
    ?selected:items.findIndex(item=>!item.disabled);
  return <div ref={list} role="tablist" aria-label={label} className="sr-tabs" data-variant={variant} onKeyDown={navigate}>
    {items.map((item,index)=><Button key={item.value} role="tab" aria-controls={item.panelId}
      aria-selected={index===selected} variant={variant==='segmented'?'ghost':'tab'}
      disabled={item.disabled} tabIndex={index===entry?0:-1}
      onClick={()=>{if(index!==selected)onValueChange(item.value);}}>{item.label}</Button>)}
  </div>;
}
