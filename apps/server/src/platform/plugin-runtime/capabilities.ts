import {z} from 'zod';
import type {Script} from '../../infra/script/index.js';
import type {PluginDataAPI,ToolDeclaration} from '@sillyrealms/contracts/plugin';
import type {Target} from '@sillyrealms/contracts/session';
import type {JsonObject} from '@sillyrealms/contracts/stage';
import type {Package} from '../plugins/index.js';
import type {Scope,CapabilityProvider,ToolCandidate,ToolResult,ContextContribution} from '../agent/capabilities.js';
import type {Source,CompletedHook} from '../session-runtime/extension.js';
import {ports,runDataPorts,hookPorts} from './ports.js';

function projection(providerId:string,{executionId,mode,input,target,definition,model}:Scope){
  return {providerType:'plugin',providerId,executionId,mode,input,target,definition,model};
}
function parameters(tool:ToolDeclaration){
  const entries=Object.entries(tool.arguments??{});
  return {type:'object',additionalProperties:false,required:entries.map(([k])=>k),
    properties:Object.fromEntries(entries.map(([k,type])=>[k,{type}]))};
}
const object=z.record(z.string(),z.json());
const refs=z.array(z.strictObject({refId:z.string().min(1).refine(v=>v.trim()===v)}));
export function pluginProvider(bundle:Package,script:Script|undefined,pluginData:PluginDataAPI,resourceVersion:string):Source {
  const {id,name,runtime,version,ui}=bundle.manifest;
  const ref={providerType:'plugin',providerId:id} as const;
  const tools=runtime?.tools??[];
  const completed=runtime?.hooks?.includes('run.completed');
  const finish:CompletedHook=(input,ctx)=>script!.callIndependent({
    path:['hooks','run.completed'],args:[input],context:{sessionId:ctx.sessionId},
    signal:ctx.signal,captureError:!!ctx.span,strictPortArgs:true,ports:{
      ...hookPorts(pluginData,ctx),
      'agent.complete':ctx.agent.complete as (raw:unknown)=>Promise<unknown>,
    },
  });
  async function components(target:Pick<Target,'sessionId'>,requested:Parameters<NonNullable<Source['components']>>[1],signal:AbortSignal){
    signal.throwIfAborted();
    if(!target.sessionId)throw Error('SESSION_REQUIRED');
    return bundle.components(requested);
  }
  const bind:NonNullable<Source['bind']>=(target,binding)=>{
    const ctx={...target,world:binding.world??null,mode:binding.mode};
    function invoke(scope:Scope,method:'variables'|'dynamicContext') {
      const context=method==='dynamicContext';
      const api=ports(pluginData,scope.history,false);
      const data=context?binding.runData:binding.variablesRunData;
      if(data) Object.assign(api,runDataPorts(data,scope.signal));
      return script!.call({path:[method],strictPortArgs:true,signal:scope.signal,context:ctx,
        args:[projection(id,scope)],ports:api});
    }
    const provider:CapabilityProvider={provider:ref,variablePath:['variables',id],toolNames:binding.need.toolNames,
      ...(binding.need.skillNames?.length&&{current:()=>!binding.instanceSignal?.aborted}),
      ...(binding.need.includeVariables&&runtime?.variables?.length&&{async variables(scope:Scope){
        const value=object.parse(await invoke(scope,'variables'));
        if(Object.keys(value).some(k=>!runtime.variables!.includes(k)))throw Error('UNDECLARED_VARIABLE');
        return value;
      }}),
      ...(binding.need.includeContext&&runtime?.dynamicContext&&{async dynamicContext(scope:Scope){
        return await invoke(scope,'dynamicContext') as ContextContribution[];
      }}),
      ...binding.need.toolNames.length>0&&{tools(scope:Scope){
        return tools.filter(t=>binding.need.toolNames.includes(t.name)).map((tool):ToolCandidate=>({
          name:tool.name,description:tool.description,parameters:parameters(tool),
          async execute(args:JsonObject,signal:AbortSignal){
            const output=await script!.call({path:['tools',tool.name],strictPortArgs:true,args:[args,projection(id,scope)],signal,
              context:ctx,ports:ports(pluginData,scope.history,binding.mode==='run',signal)}) as ToolResult;
            if(output.references===undefined)return output;
            return {...output,references:refs.parse(output.references).map(({refId})=>({...ref,refId}))};
          },
          display(value){return {label:tool.title,summary:value.summary??''};},
        }));
      }}};
    const skills=bundle.skills.filter(s=>binding.need.skillNames?.includes(s.name))
      .map(s=>({...s,provider:id,view:bundle.view,instance:resourceVersion}));
    return {skills,revision:version,
      ...runtime&&(binding.need.includeVariables||binding.need.includeContext||binding.need.toolNames.length)&&{provider},
      ...completed&&binding.need.completion&&binding.mode==='run'&&{hooks:{'run.completed':finish}}};
  };
  return {id,title:name,variableNames:runtime?.variables??[],completion:!!completed,tools,runDataNamespace:'plugin/'+id,
    variables:!!runtime?.variables,dynamicContext:!!runtime?.dynamicContext,
    skills:bundle.skills.filter(skill=>!skill.disableModelInvocation).map(skill=>skill.name),
    ...(ui&&{
    readUI:()=>({ui:{...ref,name,version:resourceVersion,components:ui.components??[],slots:ui.slots??[],messageRules:ui.messageRules??[]}}),
    components,resourceVersion:()=>resourceVersion}),...((runtime||bundle.skills.length)&&{bind})};
}
