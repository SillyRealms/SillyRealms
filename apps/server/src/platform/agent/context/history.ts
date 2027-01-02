import type {ToolProvider} from '@sillyrealms/contracts/plugin';
import type {HistoryEntry} from '../history.js';
import type {Message,ToolMessage} from '../model.js';

export type Group={first:string;last:string;messages:Message[];current?:boolean};
export function* groupHistory(pages:Iterable<readonly HistoryEntry[]>,remember?:(message:ToolMessage,provider:ToolProvider|null)=>void):Generator<Group> {
  let open:Group|undefined;
  let runId:string|undefined;
  let calls:Map<string,string>|undefined;
  for(const page of pages) for(const row of page) {
    if(open && row.runId!==runId) throw Error('HISTORY_INCOMPLETE');
    const message=row.payload.message;
    if(!open) {open={first:row.entryId,last:row.entryId,messages:[]};runId=row.runId;}
    open.last=row.entryId;
    open.messages.push(message);
    if(calls) {
      if(row.type!=='message'||message.role!=='toolResult'||calls.get(message.toolCallId)!==message.toolName) throw Error('HISTORY_INCOMPLETE');
      const {tool,provider}=row.ext_data;
      remember?.(message,tool?.status==='success'&&provider?provider:null);
      calls.delete(message.toolCallId);
      if(calls.size) continue;
      calls=undefined;
    } else if(row.type==='context') continue;
    else if(message.role==='toolResult'||(open.messages.length>1 && message.role!=='user')) throw Error('HISTORY_INCOMPLETE');
    else if(message.role==='assistant') {
      const items=message.content.filter(b=>b.type==='toolCall');
      if(items.length) {
        calls=new Map(items.map(b=>[b.id,b.name]));
        if(calls.size!==items.length) throw Error('HISTORY_INCOMPLETE');
        continue;
      }
    }
    yield open;
    open=undefined;
  }
  if(open) throw Error('HISTORY_INCOMPLETE');
}
