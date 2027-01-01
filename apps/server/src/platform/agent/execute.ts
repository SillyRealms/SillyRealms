import {observeWrites} from './observe.js';
import {notifier,type Steps} from './hooks.js';
import {textOf,type DeltaObserver,type Diagnostic,type Message,type ModelInfo,type Reply} from './model.js';
import type {Receipt,HistoryReader,AssistantSnapshot,ToolRecord,Usage} from './history.js';
import {bind,type Scope} from './capabilities.js';
import {copyJson,safeCode} from './values.js';
import {prepare} from './context/prepare.js';
import {select,type Binding} from './tools/select.js';
import {requester} from './inference/request.js';
import {budget,admit,type MessageSource} from './inference/budget.js';
import {drive} from './inference/driver.js';
import type {Direct,Formal,RunOutcome,Temporary} from './runtime.js';

type Task=Formal|Temporary|Direct;
export type ProgressObserver={
  assistant?:(value:AssistantSnapshot & {seq?:number})=>void;
  tool?:(value:ToolRecord & {resultEntryId?:string})=>void;
  usage?:(value:Usage)=>void;compacting?:()=>void;delta?:DeltaObserver;compact?:(event:Steps['afterCompaction'])=>void;
  finished?:(finishReason:Reply['finishReason'])=>void};
export type RunObserver=ProgressObserver & {accepted:(receipt:Receipt)=>void};
function observe<T>(fn:((value:T)=>void)|undefined,value:T) {
  try {if(fn) void Promise.resolve(fn(structuredClone(value))).catch(()=>{});} catch { /* observer disconnected */ }
}
function readOnly(reader:HistoryReader):HistoryReader {
  const view:HistoryReader={
    seen:reader.seen,successfulReferences:reader.successfulReferences,
    recent:n=>copyJson(reader.recent(n)),run:id=>copyJson(reader.run(id)),page:q=>copyJson(reader.page(q)),
  };
  return Object.freeze(view);
}
function explicitMessages(messages:Direct['messages']):Message[] {
  if(!messages.length) throw Error('INVALID_MESSAGES');
  const timestamp=Date.now();
  return messages.map(({role,content})=>{
    if(typeof content!=='string'||!['system','user','assistant'].includes(role)) throw Error('INVALID_MESSAGES');
    return role==='assistant'?{role,content:[{type:'text',text:content}],timestamp,stopReason:'stop'}:{role,content,timestamp};
  });
}

const isDirect=(task:Task):task is Direct=>task.meta.mode==='complete';
const isFormal=(task:Task):task is Formal=>task.meta.mode==='run';

async function prepareTask(task:Task,model:ModelInfo,signal:AbortSignal,diagnostics:Diagnostic[]):
Promise<{source:MessageSource;tools:Map<string,Binding>}> {
  const {executionId}=task.meta;
  const providers=task.providers??[];
  if(isDirect(task)){
    const messages=explicitMessages(task.messages);
    const scope=Object.freeze({executionId,mode:task.meta.mode,model,signal});
    const tools=await select(bind(scope,providers,diagnostics),task.builtinTools);
    return {source:{messages},tools};
  }
  const {definition,history,input,trace}=task;
  if(!input.trim())throw Error('EMPTY_INPUT');
  const scope:Scope=Object.freeze({executionId,input,mode:task.meta.mode,model,signal,
    definition:Object.freeze({id:definition.id,name:definition.name}),
    ...(history && {target:copyJson(history.target),history:readOnly(history.reader)})});
  const bound=bind(scope,providers,diagnostics);
  const tools=await select(bound,task.builtinTools);
  const effective=history?.effective()??{pages:[]};
  const context=trace?.begin('context');
  try {
    context?.put('history',{target:history?.target,summary:effective.summary});
    const prepared=await prepare(definition,bound,context);
    admit(prepared,diagnostics,history);
    context?.put('result',{...prepared,diagnostics});
    context?.end();
    return {source:{definition,prepared,history:effective},tools};
  } catch(error) {context?.fail(error,signal.aborted);throw error;}
}

function accept(task:Formal,source:MessageSource){
  if(!source.prepared) throw Error('INVALID_EXECUTION');
  const {prepared}=source;
  const record=task.trace?observeWrites(task.record,task.trace):task.record;
  task.check?.();
  const receipt=record.accept({executionId:task.meta.executionId,agentId:task.meta.agentId,target:task.history.target,
    contextProviders:prepared.contextProviders,contexts:prepared.contributions.filter(c=>c.keep).map(c=>c.entry),input:prepared.input});
  return {record,receipt};
}

function perform(task:Formal,observer:RunObserver):Promise<RunOutcome>;
function perform(task:Temporary|Direct,observer:ProgressObserver):Promise<Reply>;
async function perform(task:Task,observer:ProgressObserver & Partial<RunObserver>):Promise<RunOutcome|Reply> {
  const {trace,signal=new AbortController().signal,meta:{executionId},check}=task;
  signal.throwIfAborted();
  check?.();
  const options=copyJson(task.options??{});
  const {id,contextWindow,maxTokens,reasoning}=task.model;
  const info=Object.freeze({id,contextWindow,maxTokens,reasoning});
  const model={...info,request:task.model.request.bind(task.model)};
  const diagnostics:Diagnostic[]=[{event:'execution',executionId}];
  const {source,tools}=await prepareTask(task,info,signal,diagnostics);
  const hooks=notifier(task.hooks);
  const notify:typeof hooks=(name,param)=>{
    if(name==='beforeCompaction') observe(observer.compacting,undefined);
    hooks(name,param);
  };
  signal.throwIfAborted();
  const formal=isFormal(task)?accept(task,source):undefined;
  const {record,receipt}=formal??{};
  if(receipt){
    observe(observer.accepted,receipt);
    notify('messageCommitted',{entryId:receipt.userEntryId,role:'user',status:'complete'});
  }
  let tip=receipt?.tipEntryId;
  let compactionId=source.history?.summary?.entryId??null;
  const requests=requester(model,options,signal,notify,diagnostics,(usage,adopt,requestUsage)=>{
    trace?.update({usage});
    if(record&&source.definition){
      const {context}=source.definition;
      record.progress(usage,adopt&&tip?{compactionId,throughEntryId:tip,diagnostics:{modelId:id,latestContext:{
        inputTokens:requestUsage?.inputTokens??null,
        outputTokens:requestUsage?.outputTokens??null,
        cacheReadTokens:requestUsage?.cacheReadTokens??null,
        cacheWriteTokens:requestUsage?.cacheWriteTokens??null,
        totalTokens:requestUsage?.totalTokens??null,
        maxContextTokens:Math.min(contextWindow,context.maxContextTokens),
        maxOutputTokens:Math.min(maxTokens,context.maxOutputTokens,options.maxOutputTokens??maxTokens)}}}:undefined);
    }
    observe(observer.usage,usage);
  },executionId,trace,check);
  let stopReason:string|null=null,reply:Reply|undefined,saved:AssistantSnapshot|undefined;
  try {
    signal.throwIfAborted();
    const selection=trace?.begin('tools');
    selection?.put('result',{tools:[...tools.values()].map(({ref,declaration})=>({ref,declaration})),diagnostics:diagnostics.filter(item=>item.event==='selection'||item.event==='provider')});
    selection?.end();
    const plan=budget({trace,source,model,options,receipt,tools:[...tools.values()].map(t=>t.declaration),
      notify,requests,diagnostics,commit:cut=>{
        const position=record?.compaction(cut);
        if(position) compactionId=position.entryId;
        return position?.entryId??null;
      },onCompact:e=>observe(observer.compact,e)});
    reply=await drive({trace,model:info,signal,check,tools,requests,plan,record,notify,diagnostics,onDelta:observer.delta,
      onAssistant(snapshot,position){
        observe(observer.assistant,position?{...snapshot,seq:position.seq}:snapshot);
        // Keep only the latest saved reply. A tool batch cannot become the final answer.
        if(formal)saved=snapshot.message.content.some(b=>b.type==='toolCall')?undefined:snapshot;
      },
      onTool:(result,position)=>observe(observer.tool,position?{...result,resultEntryId:position.entryId}:result),
      advance:id=>{tip=id;}});
    observe(observer.finished,reply.finishReason);
    if(!formal) return reply;
    if(reply.finishReason==='length') stopReason='length';
  } catch(error) {
    if(!formal) throw error;
    stopReason=signal.aborted?'cancelled':safeCode(error,'EXECUTION_FAILED');
  }
  const outcome={usage:requests.usage,diagnostics};
  const settlement=formal.record.settle(stopReason?{...outcome,status:'stopped',stopReason}:{...outcome,status:'completed',stopReason:null});
  for(const message of settlement.committed) notify('messageCommitted',message);
  return {...settlement,text:reply?.text??(saved?textOf(saved.message):''),...(reply&&{finishReason:reply.finishReason})};
}
export function execute(task:Temporary,observer:ProgressObserver={}):Promise<Reply>{
  return perform(task,observer);
}
export function complete(task:Direct,observer:ProgressObserver={}):Promise<Reply>{
  return perform(task,observer);
}
export function run(task:Formal,observer:RunObserver):Promise<RunOutcome>{
  return perform(task,observer);
}
