import type {Observation} from '@sillyrealms/contracts/observation';
import {randomUUID} from 'node:crypto';
import {Agent,type AgentTool} from '@earendil-works/pi-agent-core';
import {createAssistantMessageEventStream,type AssistantMessage} from '@earendil-works/pi-ai';
import type {Group} from '../context/history.js';
import {toolProvider} from '@sillyrealms/contracts/plugin';
import type {RunRecorder,AssistantSnapshot,ToolRecord,EntryPosition} from '../history.js';
import type {Notify} from '../hooks.js';
import {textOf,type Assistant,type DeltaObserver,type ToolMessage,type Reply,type Diagnostic,type ModelInfo} from '../model.js';
import {invokeTool,type Result} from '../tools/result.js';
import type {Binding} from '../tools/select.js';
import {type JsonObject} from '../values.js';
import type {budget} from './budget.js';
import type {Requester} from './request.js';
import {deltas} from './usage.js';

interface Drive {
  trace:Observation|undefined;
  signal:AbortSignal;model:ModelInfo;check:(()=>void)|undefined;
  tools:Map<string,Binding>;requests:Requester;plan:ReturnType<typeof budget>;
  onAssistant:(value:AssistantSnapshot,position?:EntryPosition)=>void;
  onTool:(value:ToolRecord,position?:EntryPosition)=>void;
  record:RunRecorder|undefined;notify:Notify;
  diagnostics:Diagnostic[];onDelta:DeltaObserver|undefined;advance:(id:string)=>void;
}

// Pi owns validation, parallel dispatch and continuation. The bound model owns streaming.
// Only the completed call list crosses into Pi. The original snapshot is used for history.
export async function drive({trace,signal,model,check,tools,requests,plan,record,notify,diagnostics,onDelta,onAssistant,onTool,advance}:Drive):Promise<Reply>{
  let failure:unknown;
  let failedTool=false;
  let final:Assistant|undefined;
  let batch:Group|undefined;
  let calls: {id:string;binding:Binding}[]=[];
  const results=new Map<string,Result>();
  const cost={input:0,output:0,cacheRead:0,cacheWrite:0};
  const adapter={...model,name:model.id,provider:'bound',api:'openai-completions' as const,baseUrl:'',input:['text' as const],cost};
  const executable:AgentTool[]=[...tools.values()].map(binding=>({
    ...binding.declaration,label:binding.ref.name,
    async execute(id,args){
      try {check?.();} catch(error){failure=error;}
      const result:Result=failedTool || failure || signal.aborted?
        {status:'interrupted',value:{text:'Tool execution interrupted.'}}:
        await invokeTool(binding,id,args as JsonObject,signal,requests.index,trace,plan.recent.data(binding));
      results.set(id,result);
      diagnostics.push({event:'tool',ref:binding.ref,callId:id,status:result.status});
      if(result.status!=='success') failedTool=true;
      return {content:[{type:'text',text:result.value.text}],isError:result.status!=='success',details:{}};
    },
  }));

  async function infer() {
    const phase=batch?'continuation':'initial';
    if(batch && batch.messages.length!==calls.length+1) throw Error('TOOL_INCOMPLETE');
    const messages=await plan.assemble(batch);
    const messageId=randomUUID();
    const emit=deltas(onDelta);
    let partial:Assistant|undefined;
    let writing=false;
    const save=(message:Assistant,status:'streaming'|'complete'|'partial')=>{
      const visible=message.content.some(b=>b.type==='text'?!!b.text:b.type==='thinking'?!b.redacted&&!!b.thinking:status==='complete');
      if(!visible && !partial) return;
      writing=true;
      const snapshot:AssistantSnapshot={messageId,status,message,calls:status==='complete'?
        calls.map(c=>({id:c.id,modelName:c.binding.declaration.name,toolRef:c.binding.ref})):[]};
      const position=record?.assistant(snapshot);
      onAssistant(snapshot,position);
      writing=false;
      if(status==='streaming') partial=message;
      else {
        partial=undefined;
        if(position) {
          advance(position.entryId);
          notify('messageCommitted',{entryId:position.entryId,role:'assistant',status});
        }
      }
      emit(message);
      return position?.entryId??messageId;
    };
    calls=[];
    results.clear();
    try {
      const reply=await requests.send({phase,messages,tools:[...tools.values()].map(t=>t.declaration),
        ...(plan.preservePrefix!==undefined&&{preservePrefix:plan.preservePrefix}),
        maxOutputTokens:plan.output,onPartial:m=>save(m,'streaming')});
      const m=reply.message;
      const candidate=m.content.filter(b=>b.type==='toolCall');
      const invalid=candidate.some(c=>!c.id.trim() || !tools.has(c.name)) ||
        new Set(candidate.map(c=>c.id)).size!==candidate.length ||
        ((m.stopReason==='toolUse')!==Boolean(candidate.length));
      if(m.stopReason==='error'||m.stopReason==='aborted'||(m.stopReason!=='length' && invalid)) {
        save(m,'partial');
        throw Error(reply.errorCode??(invalid?'MODEL_OUTPUT_INVALID':'MODEL_FAILED'));
      }
      if(m.stopReason==='stop' && !textOf(m).trim()) {
        save(m,'partial');
        throw Error('MODEL_OUTPUT_INVALID');
      }
      if(m.stopReason==='toolUse') calls=candidate.map(c=>({id:c.id,binding:tools.get(c.name)!}));
      const first=save(m,m.stopReason==='length'?'partial':'complete');
      final=m;
      if(first && calls.length) batch={first,last:first,messages:[m],current:true};
      const message:AssistantMessage={
        role:'assistant',api:adapter.api,provider:adapter.provider,model:model.id,
        timestamp:m.timestamp,stopReason:m.stopReason,
        content:m.stopReason==='length'?m.content.filter(c=>c.type!=='toolCall'):m.content,
        usage:{...cost,totalTokens:0,cost:{...cost,total:0}},
      };
      const stream=createAssistantMessageEventStream();
      stream.push({type:'done',reason:m.stopReason,message});
      return stream;
    } catch(error) {
      if(partial&&!writing) save(partial,'partial');
      throw error;
    }
  }
  const agent=new Agent({
    initialState:{model:adapter,tools:executable},
    streamFn:async()=>{
      try { return await infer(); }
      catch(error) {failure=error;throw error;}
    },
    toolExecution:'parallel',
    finishTurn:()=>failedTool||failure||signal.aborted||final?.stopReason==='length'?{action:'end'}:undefined,
  });
  const abort=()=>agent.abort();
  // Wait for the whole parallel batch when a tool can shrink its result. Reserve
  // ordinary results and every compact response before spending in call order.
  const timestamps=new Map<string,number>();
  function pending({id,binding}:typeof calls[number],timestamp:number) {
    const result=results.get(id);
    const status=result?.status??(signal.aborted?'interrupted':'failed');
    const value=result?.value??{text:'Tool execution failed.'};
    const message=(v:typeof value):ToolMessage=>({role:'toolResult',toolName:binding.declaration.name,toolCallId:id,
      isError:status!=='success',content:[{type:'text',text:v.text}],timestamp});
    const minimum=result?.finish?binding.tool.compact!():value;
    return {binding,result,status,value,message,minimum};
  }
  function flush(group:Group){
    const rows=calls.map(call=>pending(call,timestamps.get(call.id)!));
    const messages=rows.map(r=>r.message(r.minimum));
    for(const [order,row] of rows.entries()){
      const {binding,status,result}=row;
      let delivered=result;
      if(result?.finish){
        const value=binding.tool.beforeCommit?.(row.value)??row.value;
        messages[order]=row.message(value);
        const fits=plan.fits([group.messages[0]!,...messages]);
        delivered=result.finish(fits?value:row.minimum);
        messages[order]=row.message(delivered.value);
      }
      saveTool(group,order,messages[order]!,status,delivered);
    }
    timestamps.clear();
  }
  function saveTool(group:Group,order:number,message:ToolMessage,status:ToolRecord['status'],result?:Result){
    const {ref,tool:{title}}=calls[order]!.binding;
    const tool:ToolRecord={assistantEntryId:group.first,order,toolRef:ref,status,message,
      ...(status==='success'&&result?.value.data&&{data:result.value.data}),
      ...(title&&{display:{label:title}})};
    const position=record?.toolResult(tool);
    if(!position||position.inserted)onTool(tool,position);
    group.messages.push(tool.message);
    plan.recent.add(tool.message,toolProvider(ref,tool.data));
    group.last=position?.entryId??randomUUID();
    if(position?.inserted){
      advance(position.entryId);
      notify('messageCommitted',{entryId:position.entryId,role:'toolResult',status:tool.status});
    }
  }
  const unsubscribe=agent.subscribe(event=>{
    if(event.type==='tool_execution_end' && event.isError) failedTool=true;
    if(failure || event.type!=='message_end'||event.message.role!=='toolResult') return;
    const {toolCallId}=event.message;
    try {
      const order=calls.findIndex(c=>c.id===toolCallId);
      if(!batch || order<0) throw Error('TOOL_INCOMPLETE');
      const ref=calls[order]!.binding.ref;
      const result=results.get(toolCallId);
      if(!result&&trace){
        const node=trace.begin('tool',{name:('builtin' in ref?'builtin':ref.providerId)+'.'+ref.name});
        const assistant=batch.messages[0];
        const call=assistant?.role==='assistant'?assistant.content.find(block=>block.type==='toolCall'&&block.id===toolCallId):undefined;
        node.put('input',{toolCallId,toolRef:ref,arguments:call?.type==='toolCall'?call.arguments:undefined});
        node.put('error',{reason:'TOOL_DISPATCH_REJECTED',result:event.message.content});
        node.end(signal.aborted?'cancelled':'failed');
      }
      if(calls.some(c=>c.binding.tool.compact)){
        timestamps.set(toolCallId,event.message.timestamp);
        if(timestamps.size===calls.length)flush(batch);
        return;
      }
      const row=pending(calls[order]!,event.message.timestamp);
      saveTool(batch,order,row.message(row.value),row.status,result);
    } catch(error) {failure=error;agent.abort();throw error;}
  });
  signal.throwIfAborted();
  signal.addEventListener('abort',abort,{once:true});
  try {
    // Pi dispatches the tool loop. The bound stream gets the entire prompt from
    // plan.assemble(), including any caller-provided system or assistant tail.
    await agent.prompt([]);
    if(failure) throw failure;
    signal.throwIfAborted();
    if(failedTool) throw Error('TOOL_FAILED');
    if(!final || (final.stopReason!=='stop' && final.stopReason!=='length')) throw Error('MODEL_OUTPUT_INCOMPLETE');
    return {text:textOf(final),finishReason:final.stopReason,usage:requests.usage,diagnostics};
  } catch(error) {throw failure??error;}
  finally {unsubscribe();signal.removeEventListener('abort',abort);plan.dispose();}
}
