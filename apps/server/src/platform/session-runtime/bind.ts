import {pluginIdPattern} from '@sillyrealms/contracts/plugin';
import {dependencies} from '../../infra/templates/compiler.mjs';
import type {Services} from './invoke.js';
import type {WriteLease} from '../threads/index.js';
import type {Target} from '@sillyrealms/contracts/session';
import {type AgentDefinition} from '../agent/definition.js';
import type {CapabilityProvider} from '../agent/capabilities.js';
import type {Span} from '@sillyrealms/contracts/observation';
import {composeSkills,type BoundSkill} from '../skills/index.js';
import type {Binding,StateMethod,WorldAccess} from './extension.js';
import {snapshot,type Acquired} from './hooks.js';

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
export function bindWorld(s:Services,sessionId:string,threadId:string|undefined,throughRunId:string|null,writable=false){
  const service=s.world;
  const world=service?.display(sessionId);
  const window=threadId?{threadId,throughRunId}:undefined;
  const call=(method:StateMethod,request:unknown)=>{
    if(!world||!service?.state)throw Error('WORLD_UNAVAILABLE');
    if(service.binding(sessionId)?.worldId!==world.worldId||service.revision(world.worldId)!==world.revision)
      throw Error('WORLD_REVISION_CONFLICT');
    // A session-only binding may query global/session values but has no thread window.
    if(!threadId&&(method!=='query'||(request as {target?:{scope?:unknown}}|null)?.target?.scope==='run'))
      throw Error('THREAD_REQUIRED');
    return service.state[method](sessionId,request,window);
  };
  const access:WorldAccess=world?{world:snapshot(world),state:{
    query:request=>call('query',request),
    latestRunSnapshot:(request={})=>call('latestRunSnapshot',request),
    previousRunSnapshot:request=>call('previousRunSnapshot',request),
    ...writable&&window&&{update:(request:unknown)=>call('update',request)},
  }}:{};
  return {access,admitted(runId:string){if(window)window.throughRunId=runId;}};
}
// Only explicitly selected sources supply capabilities. Notification listeners
// and the preset owner share the lease without entering the model catalogue.
export function selectExecution(s:Services,lease:Acquired,target:Target|undefined,
  source:{definition:Resolved}|{plugins:readonly string[]},initial?:Span){
  const definition='definition' in source?source.definition:undefined;
  const plugins='plugins' in source?source.plugins:source.definition.plugins;
  const owner=definition?.id.includes('#')?definition.id.split('#')[0]:undefined;
  if(!target&&definition&&(definition.useWorld||plugins.length||owner))throw Error('SESSION_REQUIRED');
  const dependencies=new Map<string,string>();
  for(const [index,id] of plugins.entries()){
    const status=s.pluginStatus?.(id)??(lease.lookup(id)?'active':'missing');
    dependencies.set(id,status);
    // Presets retain unavailable references. Only complete() requires every explicit plugin.
    if(!definition&&status!=='active'){
      initial?.put('dependency',{index,id,status});
      const error=status==='missing'?'PLUGIN_MISSING':status==='disabled'?'PLUGIN_DISABLED':'PLUGIN_UNAVAILABLE';
      throw Object.assign(Error(error),{index,pluginId:id,packageField:'plugins['+index+']/'+id});
    }
    if(status==='active')lease.include(id);
  }
  if(owner&&pluginIdPattern.test(owner))lease.include(owner);
  initial?.put('sources',{useWorld:definition?.useWorld??false,plugins:[...dependencies]});
  return {lease,definition,plugins,dependencies,s};
}

export async function bind(plan:ReturnType<typeof selectExecution>,target:Target|undefined,
  call:Omit<Binding,'need'|'runData'|'variablesRunData'>,
  input:string|undefined,history?:WriteLease['history'],data?:(namespace:string,provider:string,phase:Phase)=>Data,initial?:Span){
  const {definition,s,lease}=plan;
  const skills:BoundSkill[]=[];
  const providers:CapabilityProvider[]=[];
  const versions:Record<string,string|number>=Object.create(null);
  const paths=definition?.instructions.filter(n=>n.enabled!==false).flatMap(n=>dependencies(n.content))??[];
  if(definition?.useWorld){
    const binding=target&&s.world?.binding(target.sessionId);
    if(!target||!binding||!history||!s.world||input===undefined||!call.threadId)throw Error('WORLD_UNAVAILABLE');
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
    if(plan.dependencies.get(id)!=='active')continue;
    const source=lease.bound.get(id)?.source;
    if(source&&(!source.variableNames?.length||typeof field==='string'&&!source.variableNames.includes(field)))
      throw Object.assign(Error('INVALID_VARIABLE'),{pluginId:id,field,packageField:'variables['+id+'].'+field});
    requested.add(id);
  }
  initial?.put('dependencies',paths);
  for(const id of plan.plugins){
    call.signal.throwIfAborted();
    const instance=lease.bound.get(id),source=instance?.source;
    if(plan.dependencies.get(id)!=='active'||!instance||!source?.bind)continue;
    const includeVariables=!!definition&&requested.has(id)&&!!source.variables;
    const includeContext=!!definition&&!!source.dynamicContext;
    const toolNames=source.tools.map(t=>t.name);
    const skillNames=source.skills??[];
    if(!includeVariables&&!includeContext&&!toolNames.length&&!skillNames.length)continue;
    const scope=(phase:Phase)=>(phase==='variables'?includeVariables:includeContext)&&source.runDataNamespace&&data?
      phaseData(data(source.runDataNamespace,id,phase),instance.abort.signal):undefined;
    const variables=scope('variables'),context=scope('context');
    const need=snapshot({includeVariables,includeContext,toolNames,skillNames});
    const {provider,revision,skills:handles}=source.bind(target,Object.freeze({...call,need,instanceSignal:instance.abort.signal,
      ...variables&&{variablesRunData:variables.access},...context&&{runData:context.access}}));
    if(provider){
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
  }
  const builtinTools=skills.length?composeSkills(skills,lease.schedule):[];
  initial?.put('skills',skills.map(({provider,name,revision})=>({provider:{providerType:'plugin',providerId:provider},name,revision})));
  return {providers,builtinTools,versions,
    check(){
      call.signal.throwIfAborted();
      if(providers.some(p=>p.current?.()===false))throw Error('SOURCE_REVOKED');
    }};
}
