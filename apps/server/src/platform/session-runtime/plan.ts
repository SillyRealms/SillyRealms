import {formal,temporary,direct,type DirectRequest,type RunRequest,type TemporaryRequest} from '@sillyrealms/contracts/agent-ui';
import type {Source} from '@sillyrealms/contracts/observation';
import type {Target} from '@sillyrealms/contracts/session';
import type {Caller,Meta} from '../agent/index.js';
import type {GenerationOptions} from '../agent/model.js';
import {mainThreadId} from './selection.js';

export type Origin=Readonly<{caller:Caller;verify():void;observe?:()=>Source}>;
export type Request=
  | {mode:'run';input:RunRequest}
  | {mode:'execute';input:TemporaryRequest}
  | {mode:'complete';input:DirectRequest};

function modelChoice(req:Pick<DirectRequest,'options'|'modelConfigId'>,target?:Target) {
  const config=target?.runtimeConfig;
  const id=req.modelConfigId??config?.apiModelConfigId;
  if(!id)throw Error('MODEL_REQUIRED');
  const level=req.options?.thinkingLevel??(config?.apiModelConfigId===id?config.thinkingLevel:null);
  const options:GenerationOptions={...(level&&{thinkingLevel:level}),
    ...(req.options?.maxOutputTokens!==undefined&&{maxOutputTokens:req.options.maxOutputTokens}),
    ...(req.options?.temperature!==undefined&&{temperature:req.options.temperature})};
  return {id,options};
}

export function plan(executionId:string,request:Request,target?:Target,origin?:Origin){
  const req=request.mode==='complete'?direct.parse(request.input):
    (request.mode==='run'?formal:temporary).parse(request.input);
  const choice=modelChoice(req,target);
  const common={executionId,modelConfigId:choice.id,
    caller:Object.freeze(origin?{...origin.caller}:{kind:'platform' as const}),
    ...req.tag!==undefined&&{tag:req.tag}};
  const session=target?Object.freeze({sessionId:target.sessionId}):null;
  if('messages' in req){
    const meta=Object.freeze({...common,mode:'complete',target:session} as const);
    return {meta,choice,req} as const;
  }
  const thread=target?Object.freeze({sessionId:target.sessionId,threadId:req.threadId??mainThreadId}):null;
  if(request.mode==='run'){
    if(!thread)throw Error('SESSION_REQUIRED');
    const meta:Meta<'run'>=Object.freeze({...common,mode:'run',target:thread,agentId:req.agentId});
    return {meta,choice,req} as const;
  }
  if(!thread&&req.threadId)throw Error('SESSION_REQUIRED');
  const meta:Meta<'execute'>=Object.freeze({...common,mode:'execute',target:thread,agentId:req.agentId});
  return {meta,choice,req} as const;
}
