import type {Message,RunPage,RunDeletion,RunView,Delta,PlatformEvent} from '@sillyrealms/contracts/session-events';

// Keep provenance local to the renderer. Reloads, pagination and gap recovery
// supply plain messages, even when a restored run is still streaming.
const liveDeltas=new WeakMap<Message,number>();
export const liveTextStart=(message:Message)=>liveDeltas.get(message);

export function append(text:string,offset:number,delta:string){
  if(offset>text.length)return null;
  return text+delta.slice(text.length-offset);
}
export function merge(old:Message|undefined,d:Delta,timestamp:number):Message|null{
  if(old&&(old.role!=='assistant'||old.status!=='streaming'))return old;
  const {snapshot,delta}=d.messages[0];
  const text=snapshot?snapshot.content:append(old?.content??'',d.offset,delta.content);
  const thought=snapshot?snapshot.reasoning_content:append(old?.reasoning_content??'',d.reasoningOffset??0,delta.reasoning_content??'');
  if(text===null||thought===null)return null;
  const message:Message={id:d.messageId,timestamp:old?.timestamp??timestamp,role:'assistant',status:d.status,content:text,...thought&&{reasoning_content:thought}};
  if(!snapshot&&d.status==='streaming'){
    const start=old?liveTextStart(old)??old.content.length:0;
    if(text.length>start)liveDeltas.set(message,start);
  }
  return message;
}

export function removeRun(page:RunPage,d:RunDeletion):RunPage{
  if(!page.items.some(r=>r.threadId===d.threadId&&r.id===d.deletedRunId))return page;
  const head=page.items[0]?.id===d.deletedRunId;
  return {...page,items:page.items.filter(r=>r.id!==d.deletedRunId),
    tipEntryId:head?d.tipEntryId:page.tipEntryId,
    activeRunId:page.activeRunId===d.deletedRunId?null:page.activeRunId};
}

export function isRunChange(e:PlatformEvent){
  return e.event==='run.created'||e.event==='run.delta'||e.event==='run.tool'||e.event==='run.usage'||
    e.event==='run.settled'||e.event==='run.settlement_failed';
}

export function reduce(page:RunPage,e:PlatformEvent,refresh:(runId:string)=>void,threadId='main'):RunPage{
  if(e.event==='run.deleted')return removeRun(page,e.data);
  if(!isRunChange(e)||e.data.threadId!==threadId)return page;
  const id=e.data.runId,run=page.items.find(r=>r.id===id);
  if(run?.finishedAt!=null)return page;
  if(e.event==='run.created'){
    if(run)return page;
    const created:RunView={id,threadId,agentId:e.data.agentId,status:'running',stopReason:null,finishedAt:null,createdAt:e.data.timestamp,
      messages:e.data.messages,tools:[],usage:{inputTokens:0,outputTokens:0,totalTokens:0,cacheReadTokens:0,cacheWriteTokens:0,complete:false}};
    return {...page,items:[created,...page.items],activeRunId:id,tipEntryId:e.data.tipEntryId};
  }
  if(!run)return page;
  const replace=(item:RunView)=>({...page,items:page.items.map(r=>r.id===id?item:r)});
  switch(e.event){
    case 'run.delta':{
      const old=run.messages.find(m=>m.id===e.data.messageId),message=merge(old,e.data,e.data.timestamp);
      if(!message){refresh(id);return page;}
      return replace({...run,messages:old?run.messages.map(m=>m===old?message:m):[...run.messages,message]});
    }
    case 'run.tool':{
      const tool=e.data.tool,old=run.tools.find(t=>t.assistantEntryId===tool.assistantEntryId&&t.toolCallId===tool.toolCallId);
      if(old&&old.status!=='running')return page;
      const tools=old?run.tools.map(t=>t===old?tool:t):
        [...run.tools,tool].sort((a,b)=>a.assistantSeq-b.assistantSeq||a.order-b.order);
      return replace({...run,tools});
    }
    case 'run.usage':return replace({...run,usage:e.data.usage});
    case 'run.settled':{
      const item:RunView=e.data.status==='completed'?{...run,status:'completed',stopReason:null,finishedAt:e.data.timestamp}:
        {...run,status:'stopped',stopReason:e.data.stopReason,finishedAt:e.data.timestamp};
      refresh(id);
      return {...replace(item),activeRunId:page.activeRunId===id?null:page.activeRunId,tipEntryId:e.data.tipEntryId};
    }
    case 'run.settlement_failed':refresh(id);
  }
  return page;
}
