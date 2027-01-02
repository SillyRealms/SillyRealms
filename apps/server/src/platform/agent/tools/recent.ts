import {toolProvider,type ToolProvider} from '@sillyrealms/contracts/plugin';
import type {Message,ToolMessage} from '../model.js';
import {copyJson,type JsonObject} from '../values.js';
import type {Binding} from './select.js';

// Keep metadata separate from model messages. Even failed or unrelated results use a slot.
export function recentTools(bindings:readonly Binding[]){
  const limit=Math.max(0,...bindings.map(b=>b.tool.recentResults??0));
  let tail:{message:ToolMessage;provider:ToolProvider|null}[]=[];
  let visible:typeof tail=[];
  function add(message:ToolMessage,provider:ToolProvider|null){
    if(!limit)return;
    tail.push({message,provider:message.isError?null:provider});
    if(tail.length>limit)tail.shift();
  }
  function snapshot(messages:readonly Message[]){
    // Only a prefix can have been compacted. Parallel calls share this snapshot.
    tail=tail.filter(row=>messages.includes(row.message));
    visible=tail.slice();
  }
  function data({ref,tool}:Binding):readonly JsonObject[]|undefined{
    if(!tool.recentResults)return;
    const {providerType,providerId}=toolProvider(ref);
    return copyJson(visible.slice(-tool.recentResults).flatMap(({provider:p})=>
      p?.providerType===providerType && p.providerId===providerId && p.toolName===ref.name && p.data?[p.data]:[]));
  }
  return {add,snapshot,data};
}
