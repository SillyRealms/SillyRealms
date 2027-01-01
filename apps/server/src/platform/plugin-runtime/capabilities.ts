import {z} from 'zod';
import type {Script} from '../../infra/script/index.js';
import type {PluginDataAPI,ToolDeclaration} from '@sillyrealms/contracts/plugin';
import type {Target} from '@sillyrealms/contracts/session';
import type {JsonObject} from '@sillyrealms/contracts/stage';
import type {Package} from '../plugins/index.js';
import type {Scope,ToolScope,CapabilityProvider,ToolCandidate,ToolResult,ContextContribution} from '../agent/capabilities.js';
import type {Source} from '../session-runtime/extension.js';
import {ports,runDataPorts,statePorts} from './ports.js';

function projection(providerId:string,{executionId,mode,target,definition,model}:ToolScope){
  return {providerType:'plugin',providerId,executionId,mode,target,definition,model};
}
function parameters(tool:ToolDeclaration){
  const entries=Object.entries(tool.arguments??{});
  return {type:'object',additionalProperties:false,required:entries.map(([k])=>k),
    properties:Object.fromEntries(entries.map(([k,type])=>[k,{type}]))};
}
const object=z.record(z.string(),z.json());
const refs=z.array(z.strictObject({refId:z.string().min(1).refine(v=>v.trim()===v)}));
type ProviderBundle=Pick<Package,'manifest'|'view'|'components'|'skills'>;
export function pluginProvider(bundle:ProviderBundle,script:Script|undefined,pluginData:PluginDataAPI,resourceVersion:string):Source {
  const {id,name,runtime,version,ui}=bundle.manifest;
  const ref={providerType:'plugin',providerId:id} as const;
  const tools=runtime?.tools??[];
  async function components(target:Pick<Target,'sessionId'>,requested:Parameters<NonNullable<Source['components']>>[1],signal:AbortSignal){
    signal.throwIfAborted();
    if(!target.sessionId)throw Error('SESSION_REQUIRED');
    return bundle.components(requested);
  }
  const bind:NonNullable<Source['bind']>=(target,binding)=>{
    const ctx={...target,world:binding.world??null,mode:binding.mode};
    const formal=binding.mode==='run';
    const lifetime=(signal:AbortSignal)=>binding.instanceSignal?AbortSignal.any([signal,binding.instanceSignal]):signal;
    function invoke(scope:Scope,method:'variables'|'dynamicContext') {
      const signal=lifetime(scope.signal);
      const context=method==='dynamicContext';
      const api={...ports(pluginData,scope.history,false,signal),...statePorts(binding.state,signal,formal)};
      const data=context?binding.runData:binding.variablesRunData;
      if(data) Object.assign(api,runDataPorts(data,signal,formal));
      return script!.call({path:[method],strictPortArgs:true,signal,context:ctx,
        args:[{...projection(id,scope),input:scope.input}],ports:api});
    }
    const provider:CapabilityProvider={provider:ref,variablePath:['variables',id],toolNames:binding.need.toolNames,
      current:()=>!binding.instanceSignal?.aborted,
      ...(binding.need.includeVariables&&runtime?.variables?.length&&{async variables(scope:Scope){
        const value=object.parse(await invoke(scope,'variables'));
        const key=Object.keys(value).find(k=>!runtime.variables!.includes(k));
        if(key!==undefined)throw Object.assign(Error('UNDECLARED_VARIABLE'),{
          packageField:id+'.manifest.json.runtime.variables',exportName:key,reason:'undeclared',
        });
        return value;
      }}),
      ...(binding.need.includeContext&&runtime?.dynamicContext&&{async dynamicContext(scope:Scope){
        return await invoke(scope,'dynamicContext') as ContextContribution[];
      }}),
      ...binding.need.toolNames.length>0&&{tools(scope:ToolScope){
        const toolScope={...projection(id,scope),...formal&&{input:scope.input}};
        return tools.filter(t=>binding.need.toolNames.includes(t.name)).map((tool):ToolCandidate=>({
          name:tool.name,description:tool.description,parameters:parameters(tool),
          async execute(args:JsonObject,requestSignal:AbortSignal){
            const signal=lifetime(requestSignal);
            const output=await script!.call({path:['tools',tool.name],strictPortArgs:true,args:[args,toolScope],signal,
              context:ctx,ports:{...ports(pluginData,scope.history,formal,signal),...statePorts(binding.state,signal,formal)}}) as ToolResult;
            if(output.references===undefined)return output;
            return {...output,references:refs.parse(output.references).map(({refId})=>({...ref,refId}))};
          },
          display(value){return {label:tool.title,summary:value.summary??''};},
        }));
      }}};
    const skills=bundle.skills.filter(s=>binding.need.skillNames?.includes(s.name))
      .map(s=>({...s,provider:id,view:bundle.view,instance:resourceVersion}));
    return {skills,revision:version,
      ...runtime&&(binding.need.includeVariables||binding.need.includeContext||binding.need.toolNames.length)&&{provider}};
  };
  return {id,title:name,variableNames:runtime?.variables??[],tools,runDataNamespace:'plugin/'+id,
    variables:!!runtime?.variables,dynamicContext:!!runtime?.dynamicContext,
    skills:bundle.skills.filter(skill=>!skill.disableModelInvocation).map(skill=>skill.name),
    ...(ui&&{
    readUI:()=>({ui:{...ref,name,version:resourceVersion,components:ui.components??[],slots:ui.slots??[],messageRules:ui.messageRules??[]}}),
    components,resourceVersion:()=>resourceVersion}),...((runtime||bundle.skills.length)&&{bind})};
}
