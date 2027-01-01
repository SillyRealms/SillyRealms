import type {AssistantMessage,Message,Models} from '@earendil-works/pi-ai';
import type {Assistant,ModelRequest,ModelResponse} from '../../agent/model.js';
import {supportsMidConversationSystemMessages,type ChatModel} from '../catalog.js';
import {AppError} from '../errors.js';
import {observeUsage,normalizeUsage} from './usage.js';
import {providerErrorCode} from './provider-error.js';
import {effectiveAgentOptions,checkAgentPayload} from './options.js';
import type {ModelProxy} from './transport.js';

function messagesFor(model:ChatModel,request:ModelRequest):Message[] {
  const messages:Message[]=[];
  const cost={input:0,output:0,cacheRead:0,cacheWrite:0};
  for(const m of request.messages) {
    if(m.role==='assistant') {
      messages.push({...m,api:m.api??'replay',model:m.model??'history',provider:m.provider??'sr',
        usage:{...cost,totalTokens:0,cost:{...cost,total:0}}});
    } else if(m.role==='system' && messages.length && !supportsMidConversationSystemMessages(model)) {
      const first=messages[0]!;
      if(request.preservePrefix||messages.length!==1||first.role!=='system') throw new AppError('MODEL_CAPABILITY_UNSUPPORTED');
      first.content+='\n\n'+m.content;
    } else messages.push({...m});
  }
  return messages;
}
type WireContent=string|{text?:string;cachePoint?:unknown}[]|null;
type WireMessage={
  role:string;content?:WireContent;parts?:WireContent;
  tool_calls?:{id:string;function?:{name:string}}[];tool_call_id?:string;
};

function reject():never {throw new AppError('MODEL_CAPABILITY_UNSUPPORTED');}

// Check the serialized prompt before sending. Pi drops some blank messages and
// may move a leading system instruction out of the provider's conversation array.
function verifyPrefix(request:ModelRequest,messages:WireMessage[],length:number) {
  if(!Array.isArray(messages)||messages.length<length ||
    (request.messages.length===length&&messages.length!==length)) reject();
  for(let index=0;index<length;index++){
    const expected=request.messages[index]!;
    const actual=messages[index]!;
    const role=actual.role==='developer'?'system':actual.role==='model'?'assistant':actual.role;
    if(role!==expected.role) reject();
    const parts=actual.content??actual.parts;
    const content=Array.isArray(parts)?parts.filter(p=>!p.cachePoint).map(p=>p.text??reject()).join(''):parts;
    const text=typeof expected.content==='string'?expected.content:expected.content.map(p=>p.type==='text'?p.text:'').join('');
    if(content!==text) reject();
  }
}
function verifyToolPairs(request:ModelRequest,messages:WireMessage[],length:number){
  if(messages.length!==request.messages.length) reject();
  // Provider IDs can be normalized. Compare the serialized pair in each batch.
  const calls=new Map<string,string>();
  for(let index=length;index<request.messages.length;index++){
    const expected=request.messages[index]!;
    const actual=messages[index]!;
    if(expected.role==='assistant'){
      if(actual.role!=='assistant')reject();
      const batch=expected.content.filter(p=>p.type==='toolCall');
      if(calls.size||batch.length!==actual.tool_calls?.length) reject();
      batch.forEach((tool,i)=>{
        const wire=actual.tool_calls![i]!;
        if(!wire.id||wire.function?.name!==tool.name) reject();
        calls.set(tool.id,wire.id);
      });
      if(new Set(calls.values()).size!==batch.length) reject();
    } else if(expected.role==='toolResult'){
      if(actual.role!=='tool'||!actual.tool_call_id||calls.get(expected.toolCallId)!==actual.tool_call_id) reject();
      calls.delete(expected.toolCallId);
    }
  }
  if(calls.size) reject();
}

function verifyPayload(model:ChatModel,request:ModelRequest,raw:unknown) {
  const payload=raw as {messages?:WireMessage[];tools?:{function?:{name:string}}[];
    system?:WireContent;config?:{systemInstruction?:WireContent};context?:{messages?:WireMessage[]};
    contents?:WireMessage[];input?:WireMessage[]};
  if(model.api==='openai-completions'){
    const actual=payload.tools?.map(t=>t.function?.name)??[];
    const requested=request.tools.map(t=>t.name);
    if(requested.length!==actual.length || requested.some((name,i)=>name!==actual[i])) reject();
    if(request.preservePrefix) verifyToolPairs(request,payload.messages??[],request.preservePrefix);
  }
  const length=request.preservePrefix;
  if(!length)return;
  const google=model.api==='google-generative-ai'||model.api==='google-vertex';
  const system=google?payload.config?.systemInstruction:payload.system;
  const messages=google?payload.contents:model.api==='pi-messages'?payload.context?.messages:
    model.api==='openai-responses'||model.api==='azure-openai-responses'?payload.input:payload.messages;
  if(!Array.isArray(messages))reject();
  verifyPrefix(request,system===undefined?messages:[{role:'system',content:system},...messages],length);
}
function snapshot(m:AssistantMessage):Assistant {
  const {role,model,api,provider,content,timestamp,stopReason,responseId,responseModel}=m;
  return {role,model,api,provider,content:JSON.parse(JSON.stringify(content)),timestamp,
    ...(responseId && {responseId}),...(responseModel && {responseModel}),
    stopReason:stopReason==='pending'||stopReason==='deferred'?'error':stopReason};
}
export async function requestPi(sdk:Pick<Models,'streamSimple'>,model:ChatModel,key:string,proxy:ModelProxy|undefined,
  request:ModelRequest):Promise<ModelResponse>{
  const {signal,options}=request;
  signal.throwIfAborted();
  const messages=messagesFor(model,request);
  const effective=effectiveAgentOptions(model,{...options,maxOutputTokens:options.maxOutputTokens});
  request.observation?.put('parameters',{model:model.id,provider:model.provider,api:model.api,effective});
  const report={input:false,output:false};
  let code:string|undefined;
  let callbackFailure:unknown;
  try {
    // The runtime already reserved the output against the real model window.
    // Disable only Pi's second heuristic (which subtracts another 4096 tokens)
    // on this private adapter copy. Still verify the exact ceiling on the wire.
    const stream=sdk.streamSimple({...model,contextWindow:0},{messages,tools:[...request.tools]},{
      ...proxy?.piOptions(model.api),signal,apiKey:key,maxRetries:0,maxTokens:effective.maxOutputTokens,
      ...(effective.temperature!==undefined && {temperature:effective.temperature}),
      ...(effective.thinkingLevel!=='off' && {reasoning:effective.thinkingLevel}),
      onPayload(payload){
        request.observation?.put('request',payload);
        try {checkAgentPayload(model.api,payload,effective);verifyPayload(model,request,payload);}
        catch(error) {code='MODEL_CAPABILITY_UNSUPPORTED';throw error;}
      },
      onProviderStreamEvent(raw) {
        request.observation?.put('response',raw);
        observeUsage(report,raw);
        if(providerErrorCode(raw)==='PROVIDER_CONTEXT_WINDOW_EXCEEDED') code='PROVIDER_CONTEXT_WINDOW_EXCEEDED';
      },
      onResponse(response){
        request.observation?.put('http',{status:response.status});
        if(response.status===429) code='PROVIDER_QUOTA';
        else if(response.status>=400) code='PROVIDER_REJECTED';
      },
    });
    const blocks=new Map<number,string>();
    for await(const event of stream) {
      signal.throwIfAborted();
      if(event.type==='text_delta'||event.type==='thinking_delta') {
        const block=event.partial.content[event.contentIndex];
        if(block?.type==='thinking'&&block.redacted) continue;
        // Pi can mutate partial while the previous delta is still queued.
        const text=(blocks.get(event.contentIndex)??'')+event.delta;
        blocks.set(event.contentIndex,text);
        const current=snapshot(event.partial);
        current.content=current.content.slice(0,event.contentIndex+1);
        const part=current.content[event.contentIndex];
        if(part?.type==='thinking')part.thinking=text;
        if(part?.type==='text')part.text=text;
        try {request.onPartial(current);} catch(error) {callbackFailure=error;throw error;}
      }
    }
    const final=await stream.result();
    signal.throwIfAborted();
    const message=snapshot(final);
    const usage=normalizeUsage(final.usage,report);
    const invalid=message.stopReason==='stop' && !message.content.some(b=>b.type==='text'&&b.text.trim());
    if(invalid){message.stopReason='error';code='MODEL_OUTPUT_INVALID';}
    const errorCode=message.stopReason==='aborted'?'RUN_STOPPED':message.stopReason==='error'?
      proxy?.failure?.code??code??providerErrorCode(final):undefined;
    return {message,...(usage&&{usage}),...(errorCode && {errorCode})};
  } catch(error) {
    if(callbackFailure) throw callbackFailure;
    throw new AppError(signal.aborted?'RUN_STOPPED':proxy?.failure?.code??code??providerErrorCode(error));
  }
}
