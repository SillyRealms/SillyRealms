import {pluginIdPattern} from '@sillyrealms/contracts/plugin';
import { z } from 'zod';
import { dependencies } from '../../infra/templates/compiler.mjs';
import { copyJson, freeze } from './values.js';

const id=z.string().min(1).refine(v=>v===v.trim());
const node=z.strictObject({id,content:z.string(),name:z.string().optional(),enabled:z.boolean().optional()});
export type ToolRef=import('@sillyrealms/contracts/plugin').UsedTool;
const schema=z.strictObject({
  id,name:id,instructions:z.array(node), specVersion:z.literal('1.1'),useWorld:z.boolean(),plugins:z.array(id.regex(pluginIdPattern)),
  context:z.strictObject({maxContextTokens:z.int().positive(),maxOutputTokens:z.int().positive(),summaryPrompt:z.string().optional()}),
});
export type AgentDefinition=Readonly<{specVersion:'1.1';useWorld:boolean;plugins:readonly string[];
  id:string; name:string; instructions:readonly Readonly<z.infer<typeof node>>[];
  context:Readonly<z.infer<typeof schema>['context']>;
}>;
function unique(items:readonly string[]) {
  if(items.length!==new Set(items).size) throw Error('DUPLICATE_DECLARATION');
}
export function parseDefinition(raw:unknown):AgentDefinition {
  const definition=schema.parse(copyJson(raw));
  unique(definition.plugins);
  unique(definition.instructions.map(n=>n.id));
  const declared=new Set(definition.plugins);
  for(const [i,node] of definition.instructions.entries()){
    let paths:ReturnType<typeof dependencies>;
    try{paths=dependencies(node.content);}
    catch(error){
      const where=error instanceof SyntaxError?error.message.match(/ at (\d+):(\d+)/):undefined;
      throw Object.assign(Error('INVALID_NARRATIVE_TEMPLATE'),{nodeId:node.id,
        packageField:'instructions['+i+'].content'+(where?'['+where[1]+']['+where[2]+']':''),cause:error});
    }
    if(node.enabled===false)continue;
    for(const [root,pluginId] of paths){
      if(root!=='variables'||typeof pluginId==='string'&&declared.has(pluginId))continue;
      throw Object.assign(Error('PLUGIN_DEPENDENCY_REQUIRED'),{nodeId:node.id,pluginId,
        packageField:'instructions['+i+'].content.variables['+pluginId+']'});
    }
  }
  return freeze(definition);
}
