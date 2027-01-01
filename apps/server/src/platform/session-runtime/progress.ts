import {randomUUID} from 'node:crypto';
import type {AssistantSnapshot,ToolRecord} from '../agent/history.js';
import type {ProgressObserver} from '../agent/execute.js';
import type {ToolRef} from '../agent/definition.js';

type Send=(name:string,data:Readonly<Record<string,unknown>>)=>void;
export function progress(send:Send,title:(ref:ToolRef)=>string=ref=>ref.name){
  let previous:{id:string;text:string;thinking:string}|undefined;
  function assistant({messageId,message,status,calls}:AssistantSnapshot,assistantSeq:number){
    const content=message.content.map(b=>b.type==='text'?b.text:'').join('');
    const reasoning_content=message.content.map(b=>b.type==='thinking'&&!b.redacted?b.thinking:'').join('');
    const prior=previous?.id===messageId?previous:undefined;
    const offset=prior?.text.length??0,reasoningOffset=prior?.thinking.length??0;
    const delta={content:content.slice(offset),reasoning_content:reasoning_content.slice(reasoningOffset)};
    previous=status==='streaming'?{id:messageId,text:content,thinking:reasoning_content}:undefined;
    send('run.delta',{messageId,offset,reasoningOffset,status,
      messages:[{role:'assistant',delta,...status!=='streaming'&&{snapshot:{content,reasoning_content}}}]});
    if(status==='complete')calls.forEach((call,order)=>send('run.tool',{tool:{assistantEntryId:messageId,
      toolCallId:call.id,assistantSeq,order,afterMessageId:messageId,label:title(call.toolRef),summary:'',status:'running'}}));
  }
  function tool(r:ToolRecord,assistantSeq:number,resultEntryId:string){
    send('run.tool',{tool:{assistantEntryId:r.assistantEntryId,toolCallId:r.message.toolCallId,assistantSeq,
      order:r.order,afterMessageId:r.assistantEntryId,label:r.display?.label??title(r.toolRef),
      summary:r.display?.summary??'',status:r.status,resultEntryId}});
  }
  return {assistant,tool};
}

export function temporaryProgress(send:Send):ProgressObserver{
  let seq=0;
  const stream=progress(send);
  return {
    summarizing:()=>send('run.summarizing',{}),compact:()=>send('run.summarized',{entryId:null}),
    usage:usage=>send('run.usage',{usage}),
    assistant(snapshot){if(snapshot.status==='complete')seq++;stream.assistant(snapshot,seq);},
    tool(result){stream.tool(result,seq,randomUUID());},
  };
}
