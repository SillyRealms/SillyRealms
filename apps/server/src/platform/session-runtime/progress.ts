import type {AgentPhase,AgentProgress} from '@sillyrealms/contracts/stream';
import type {SessionEventData} from '@sillyrealms/contracts/session-events';
import type {ProgressObserver} from '../agent/execute.js';
import type {ToolRef} from '../agent/definition.js';
import type {Acquired} from './hooks.js';

export type RequestObserver={progress?:(name:AgentPhase,data:AgentProgress['data'])=>void};

const runEvents={
  'agent.delta':'run.delta','agent.tool':'run.tool','agent.usage':'run.usage',
  'agent.compacting':'run.compacting','agent.compacted':'run.compacted',
} as const satisfies Record<AgentPhase,keyof SessionEventData>;

// Request progress and formal session notifications share a single projection.
export function progress(observer:RequestObserver,connection:AbortSignal,providers:Pick<Acquired,'bound'>,
  lifecycle:Required<Pick<ProgressObserver,'usage'|'finished'>>,
  broadcast?:(name:string,data:Record<string,unknown>)=>void):ProgressObserver{
  function send<K extends AgentPhase>(event:K,data:Extract<AgentProgress,{event:K}>['data']){
    broadcast?.(runEvents[event],data);
    if(connection.aborted||!observer.progress)return;
    // A disconnected request must not interrupt the remaining tools in a committed batch.
    try{void Promise.resolve(observer.progress(event,data)).catch(()=>{});}catch{ /* detached request */ }
  }
  const title=(ref:ToolRef)=>'builtin' in ref?ref.name:
    providers.bound.get(ref.providerId)?.source?.tools.find(tool=>tool.name===ref.name)?.title||ref.name;
  let previous:{id:string;text:string;thinking:string}|undefined;
  let assistantSeq=0;
  return {
    compacting:()=>send('agent.compacting',{}),
    compact:({entryId})=>send('agent.compacted',{entryId}),
    usage(usage){
      lifecycle.usage(usage);
      send('agent.usage',{usage});
    },
    finished:lifecycle.finished,
    assistant({messageId,message,status,calls,seq}){
      const content=message.content.map(b=>b.type==='text'?b.text:'').join('');
      const reasoning_content=message.content.map(b=>b.type==='thinking'&&!b.redacted?b.thinking:'').join('');
      const prior=previous?.id===messageId?previous:undefined;
      const offset=prior?.text.length??0,reasoningOffset=prior?.thinking.length??0;
      const delta={content:content.slice(offset),reasoning_content:reasoning_content.slice(reasoningOffset)};
      previous=status==='streaming'?{id:messageId,text:content,thinking:reasoning_content}:undefined;
      send('agent.delta',{messageId,offset,reasoningOffset,status,
        messages:[{role:'assistant',delta,...status!=='streaming'&&{snapshot:{content,reasoning_content}}}]});
      if(status!=='complete')return;
      assistantSeq=seq??assistantSeq+1;
      calls.forEach((call,order)=>send('agent.tool',{tool:{assistantEntryId:messageId,
        toolCallId:call.id,assistantSeq,order,afterMessageId:messageId,label:title(call.toolRef),summary:'',status:'running'}}));
    },
    tool(r){
      send('agent.tool',{tool:{assistantEntryId:r.assistantEntryId,toolCallId:r.message.toolCallId,assistantSeq,
        order:r.order,afterMessageId:r.assistantEntryId,label:r.display?.label??title(r.toolRef),
        summary:r.display?.summary??'',status:r.status,...r.resultEntryId&&{resultEntryId:r.resultEntryId}}});
    },
  };
}
