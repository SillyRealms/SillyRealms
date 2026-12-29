import {pluginIdPattern} from '@sillyrealms/contracts/plugin';
import {dependencies} from '../../infra/templates/compiler.mjs';
import type {Services} from './invoke.js';
import type {WriteLease} from '../threads/index.js';
import type {Target} from '@sillyrealms/contracts/session';
import {type AgentDefinition} from '../agent/definition.js';
import type {CapabilityProvider} from '../agent/capabilities.js';
import type {Span,Participant} from '@sillyrealms/contracts/observation';
import {composeSkills,type BoundSkill} from '../skills/index.js';
import type {Binding,CompletedHook,WorldAccess} from './extension.js';
import {snapshot,type Registry} from './hooks.js';

export type CompletionSource=Readonly<{
  id:string;participant:Participant;namespace:string;signal:AbortSignal;revision?:string|number;handle:CompletedHook;
}>;
type Phase='variables'|'context';
type Data=NonNullable<Binding['runData']>;
function phaseData(data:Data,instance:AbortSignal){
  let active:AbortSignal|undefined;
  function check(){
    if(!active)throw Error('PHASE_EXPIRED');
    active.throwIfAborted();
    instance.throwIfAborted();
  }
  const page:Data['page']=query=>{check();return data.page(query);};
  const access:Data='set' in data?{page,
    get(key:string,runId?:string){check();return data.get(key,runId);},
    set(key,value,version){check();return data.set(key,value,version);},
    delete(key,version){check();return data.delete(key,version);},
  }:{page,get(key:string,runId:string){check();return data.get(key,runId);}};
  return {access,async invoke<T>(signal:AbortSignal,work:()=>T|Promise<T>){
    active=signal;
    try{
      check();
      const result=work();
      return result instanceof Promise?await result:result;
    }finally{active=undefined;}
  }};
}

export type Resolved=AgentDefinition;
export type WorldCall={
  binding:NonNullable<ReturnType<NonNullable<Services['world']>['binding']>>;
  sessionId:string;threadId:string;input:string;history:WriteLease['history']['reader'];signal:AbortSignal;
  instructions:Resolved['instructions'];runData:WriteLease['history']['runData'];paths:readonly (readonly (string|number)[])[];
};
export function bindWorld(s:Services,sessionId:string,threadId:string,throughRunId:string|null){
  const service=s.world;
  const world=service?.display(sessionId);
  const window={threadId,throughRunId};
  const call=(method:'query'|'update',request:unknown)=>{
    if(!world||!service?.state)throw Error('WORLD_UNAVAILABLE');
    if(service.binding(sessionId)?.worldId!==world.worldId||service.revision(world.worldId)!==world.revision)
      throw Error('WORLD_REVISION_CONFLICT');
    return service.state[method](sessionId,request,window);
  };
  const access:WorldAccess=world?{world:snapshot(world),state:{
    query:request=>call('query',request),update:request=>call('update',request),
  }}:{};
  return {access,admitted(runId:string){window.throughRunId=runId;}};
}
export function selectExecution(reg:Registry,target:Target|undefined,definition:Resolved,mode:Binding['mode'],s:Services,threadId:string,initial?:Span){
  const owner=definition.id.includes('#')&&pluginIdPattern.test(definition.id.split('#')[0]!);
  if(!target&&(definition.useWorld||definition.plugins.length||owner))throw Error('SESSION_REQUIRED');
  const ids:string[]=[];
  const dependencies=new Map<string,string>();
  for(const [index,id] of definition.plugins.entries()){
    const status=s.pluginStatus?.(id)??(reg.lookup(id)?'active':'missing');
    dependencies.set(id,status);
    if(status==='missing'||status==='failed'){
      initial?.put('dependency',{index,id,status});
      throw Object.assign(Error(status==='missing'?'PLUGIN_MISSING':'PLUGIN_UNAVAILABLE'),{index,pluginId:id,packageField:'plugins['+index+']/'+id});
    }
    if(status==='active')ids.push(id);
  }
  if(owner)ids.push(definition.id.split('#')[0]!);
  initial?.put('sources',{useWorld:definition.useWorld,plugins:[...dependencies]});
  const boundWorld=target&&s.world?bindWorld(s,target.sessionId,threadId,s.threads.tip({sessionId:target.sessionId,threadId})?.runId??null):undefined;
  const acquired=reg.acquire(ids,target,mode,boundWorld?.access);
  if(ids.some(id=>!acquired.bound.has(id))){acquired.release();throw Error('PLUGIN_UNAVAILABLE');}
  return {...acquired,boundWorld,definition,ids,dependencies,schedule:reg.schedule,s};
}

export async function bind(plan:ReturnType<typeof selectExecution>,target:Target|undefined,call:Omit<Binding,'need'|'runData'|'variablesRunData'>,
  input:string,history?:WriteLease['history'],data?:(namespace:string,provider:string,phase:Phase)=>Data,initial?:Span){
  const {definition,s}=plan;
  const skills:BoundSkill[]=[];
  const providers:CapabilityProvider[]=[];
  const candidates:CompletionSource[]=[];
  const versions:Record<string,string|number>=Object.create(null);
  const paths=definition.instructions.filter(n=>n.enabled!==false).flatMap(n=>dependencies(n.content));
  const binding=target&&(definition.useWorld||plan.bound.size)?s.world?.binding(target.sessionId):null;
  if(definition.useWorld){
    if(!target||!binding||!history||!s.world)throw Error('WORLD_UNAVAILABLE');
    const world=await s.world.provide({binding,sessionId:target.sessionId,threadId:call.threadId,signal:call.signal,
      input,history:history.reader,runData:history.runData,instructions:definition.instructions,paths});
    if(world.provider.providerType!=='world'||world.provider.providerId!==binding.worldId)throw Error('INVALID_PROVIDER');
    providers.push(world);
    for(const body of world.bodies??[])paths.push(...dependencies(body.prompt));
  }
  const requested=new Set<string>();
  for(const [root,id,field] of paths){
    if(root!=='variables'||typeof id!=='string')continue;
    if(!plan.dependencies.has(id))throw Object.assign(Error('PLUGIN_DEPENDENCY_REQUIRED'),{pluginId:id,packageField:'variables['+id+']'});
    const source=plan.bound.get(id)?.source;
    if(source&&(!source.variableNames?.length||typeof field==='string'&&!source.variableNames.includes(field)))
      throw Object.assign(Error('INVALID_VARIABLE'),{pluginId:id,field,packageField:'variables['+id+'].'+field});
    requested.add(id);
  }
  initial?.put('dependencies',paths);
  // Lease union also includes the package defining the Agent and notification-only plugins.
  if(target)for(const id of new Set([...definition.plugins,...plan.bound.keys()])){
    call.signal.throwIfAborted();
    const instance=plan.bound.get(id),source=instance?.source;
    if(!instance||!source?.bind)continue;
    const enabled=plan.dependencies.get(id)==='active';
    const includeVariables=enabled&&requested.has(id)&&!!source.variables;
    const includeContext=enabled&&!!source.dynamicContext;
    const completion=call.mode==='run'&&!!source.completion;
    const toolNames=enabled?source.tools.map(t=>t.name):[];
    const skillNames=enabled?source.skills??[]:[];
    if(!includeVariables&&!includeContext&&!completion&&!toolNames.length&&!skillNames.length)continue;
    const scope=(phase:Phase)=>(phase==='variables'?includeVariables:includeContext)&&source.runDataNamespace&&data?
      phaseData(data(source.runDataNamespace,id,phase),instance.abort.signal):undefined;
    const variables=scope('variables'),context=scope('context');
    const need=snapshot({includeVariables,includeContext,completion,toolNames,skillNames});
    const {provider,revision,skills:handles,hooks}=source.bind(target,Object.freeze({...call,need,instanceSignal:instance.abort.signal,
      ...plan.boundWorld?.access,...variables&&{variablesRunData:variables.access},...context&&{runData:context.access}}));
    if(provider&&enabled){
      if(provider.provider.providerType!=='plugin'||provider.provider.providerId!==id)throw Error('INVALID_PROVIDER');
      providers.push({provider:provider.provider,variablePath:['variables',id],toolNames,
        ...includeVariables&&provider.variables&&{variables:s=>variables?variables.invoke(s.signal,()=>provider.variables!(s)):provider.variables!(s)},
        ...includeContext&&provider.dynamicContext&&{dynamicContext:(s,...args)=>context?context.invoke(s.signal,()=>provider.dynamicContext!(s,...args)):provider.dynamicContext!(s,...args)},
        ...toolNames.length&&provider.tools&&{tools:provider.tools.bind(provider)},
        ...provider.current&&{current:provider.current.bind(provider)},
      });
    }
    for(const skill of handles??[])if(skill.provider===id&&skillNames.includes(skill.name)&&!skill.disableModelInvocation)
      skills.push({...skill,signal:instance.abort.signal});
    if(revision!==undefined)versions[id]=revision;
    if(completion&&hooks?.runCompleted&&source.runDataNamespace){
      candidates.push({id,namespace:source.runDataNamespace,handle:hooks.runCompleted,signal:instance.abort.signal,
        participant:instance.participant??{providerType:'plugin',providerId:id,name:source.title},...revision!==undefined&&{revision}});
    }
  }
  const builtinTools=skills.length?composeSkills(skills,plan.schedule):[];
  initial?.put('skills',skills.map(({provider,name,revision})=>({provider:{providerType:'plugin',providerId:provider},name,revision})));
  return {providers,builtinTools,hasCandidates:candidates.length>0,completed:()=>candidates,definition,versions,
    check(){
      call.signal.throwIfAborted();
      if(providers.some(p=>p.current?.()===false))throw Error('SOURCE_REVOKED');
    }};
}
