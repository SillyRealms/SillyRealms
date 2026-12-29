import type {HistoryReader} from '../../platform/agent/history.js';
import type {CapabilityProvider} from '../../platform/agent/capabilities.js';
import type {WorldStore} from '../store/index.js';
import {candidates,onDemand,resolveMaterials} from './materials.js';
import {match,mention} from './mention.js';
import {reader} from './read-materials.js';
import {project,type RunData} from './variables.js';

type Instructions=readonly {id:string;content:string;enabled?:boolean|undefined}[];
type Request={
  instructions:Instructions;
  binding:NonNullable<ReturnType<WorldStore['saves']['binding']>>;
  sessionId:string;threadId:string;input:string;history:HistoryReader;signal:AbortSignal;
  runData:RunData;paths:readonly (readonly (string|number)[])[];languageName:string;
};

export function createWorldProvider(store:WorldStore,standard:Instructions){
  const builtin=new Set(standard.map(n=>n.content));
  return async function worldProvider(request:Request):Promise<CapabilityProvider>{
    const {binding,input,history,signal,paths}=request;
    signal.throwIfAborted();
    const {worldId}=binding;
    const target=store.worlds.installed(worldId);
    const provider={providerType:'world' as const,providerId:worldId};
    const rules=candidates(store.projection,worldId,'onMention');
    const matched=match(rules,input,history,provider);
    const definition=paths.some(([root])=>root==='world')?store.worlds.definition(worldId):undefined;
    const nodes=request.instructions.filter(n=>n.enabled!==false&&builtin.has(n.content));
    const materials=resolveMaterials(store.projection,worldId,matched.fresh,paths,definition,nodes);
    const variables=materials.paths.some(([key])=>key==='world'||key==='state')?project(store,binding,request,materials.paths,definition):undefined;
    const tools=reader(onDemand(store.projection,worldId),provider);
    signal.throwIfAborted();
    return {provider,bodies:materials.bodies,current(){
      const current=store.worlds.findInstall(worldId);
      return current?.revision===target.revision&&current.createdAt===target.createdAt;
    },
      ...variables&&{variablePath:[],variables:()=>variables},
      ...rules.length&&{dynamicContext:mention(matched)},
      ...tools.length&&{toolNames:tools.map(t=>t.name),tools:()=>tools}};
  };
}
