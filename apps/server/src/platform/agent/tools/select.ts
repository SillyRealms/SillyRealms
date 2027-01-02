import {modelName} from './model-name.js';
import type {ToolRef} from '../definition.js';
import type {Bound,ToolCandidate,ToolScope} from '../capabilities.js';
import type {Declaration} from '../model.js';
import {copyJson} from '../values.js';

export type Binding={ref:ToolRef;declaration:Declaration;tool:ToolCandidate};
export async function select<S extends ToolScope>({byId,invoke,diagnostics}:Bound<S>,builtin:readonly ToolCandidate[]=[]){
  const tools=new Map<string,Binding>();
  function append(ref:ToolRef,tool:ToolCandidate){
    const name=modelName(ref);
    if(tools.has(name))throw Error('TOOL_CONFLICT');
    diagnostics.push({event:'selection',ref,available:true});
    const {description,parameters}=tool;
    tools.set(name,{ref,tool,declaration:{name,description,parameters}});
  }
  for(const p of byId.values()){
    if(!p.tools)continue;
    const result=await invoke(p,'tools',async local=>{
      const candidates=new Map<string,ToolCandidate>();
      for(const item of await p.tools!(local)) {
        const {name,description,parameters}=item;
        if(!name || typeof description!=='string'||typeof item.execute!=='function'||parameters.type!=='object'
          || (p.toolNames && !p.toolNames.includes(name)) || candidates.has(name)) throw Error('INVALID_TOOL');
        candidates.set(name,Object.freeze({name,description,parameters:copyJson(parameters),execute:(...args:Parameters<ToolCandidate['execute']>)=>{
            if(p.current?.()===false)throw Error('SOURCE_REVOKED');
            return item.execute(...args);
          },
          ...(item.recentResults && {recentResults:item.recentResults}),
          ...(item.compact&&{compact:item.compact.bind(item)}),
          ...(item.beforeCommit&&{beforeCommit:item.beforeCommit.bind(item)}),
          ...(item.validateResult && {validateResult:item.validateResult.bind(item)}),
          ...(item.title && {title:item.title})}));
      }
      return candidates;
    });
    if(!result)throw Error('INVALID_TOOL');
    for(const [name,tool] of result)append({...p.provider,name},tool);
  }
  for(const tool of builtin)append({builtin:true,name:tool.name},tool);
  return tools;
}
