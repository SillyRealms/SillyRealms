// Execution producers only know this optional, synchronous notification surface.
export type Mode='run'|'execute'|'complete';
export type Participant=import('./plugin.js').ProviderRef & {name:string;version?:string;componentId?:string};
export type Source=Participant|{providerType:null;providerId:null;name:string};
export type Status='running'|'completed'|'failed'|'cancelled'|'stopped';
export type NodeStatus=Status|'partialFailure';
export type Totals=Readonly<{inputTokens:number;outputTokens:number;cacheReadTokens:number;cacheWriteTokens:number;totalTokens:number;complete:boolean}>;
export type Phase='initialize'|'context'|'accept'|'tools'|'budget'|'compact'|'model'|'assistant'|'tool'|'toolResult'|'settle'|'hook'|'implementation';
export type ModelPhase=import('./hooks.js').BeforeModelRequestInput['phase'];
export type Meta={name?:string;participant?:Participant;count?:number;phase?:ModelPhase;index?:number;model?:string;usage?:Totals;entryId?:string;error?:string};
export type PayloadPart='input'|'result'|'error'|'selection'|'catalog'|'sources'|'dependency'|'dependencies'|'skills'
  |'history'|'variables'|'instructions'|'reads'|'missing'|'parameters'|'request'|'response'|'processing'|'events';
export interface Span {
  readonly nodeId:string;
  put(part:PayloadPart,value:unknown):void;
  end(status?:Exclude<NodeStatus,'running'>,meta?:Meta):void;
  fail(error:unknown,cancelled?:boolean):void;
}
export interface Observation {
  begin(kind:Phase,meta?:Meta,parent?:Span):Span;
  update(info:{agentId?:string;agentName?:string;threadId?:string;modelId?:string;usage?:Totals}):void;
  finish(status:Exclude<Status,'running'>,reason?:string,error?:unknown):void;
}
