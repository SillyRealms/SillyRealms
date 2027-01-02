import {isDeepStrictEqual} from 'node:util';
import {dump} from 'js-yaml';
import {z} from 'zod';
import type {ToolCandidate,ToolResult} from '../../platform/agent/capabilities.js';
import type {Material} from '../store/index.js';
import type {JsonObject} from '../../platform/agent/history.js';
import {format} from './mention.js';

const lookback=5;
const instructions={
  "purpose": "Read Lorebook entries and character profiles on demand.",
  "usage": [
    "Use each entry's description to decide whether its content is needed for the current turn.",
    "Read relevant entries before responding, unless their content is already in context.",
    "Request multiple entries in one call using their exact IDs.",
    `Entries already supplied in the last ${lookback} tool results are omitted, so the result may be empty.`
  ]
};
const parameters={
  "type": "object",
  "properties": {
    "ids": {
      "type": "array",
      "description": "Exact IDs from available_materials, in the desired order.",
      "items": {
        "type": "string",
        "minLength": 1
      },
      "minItems": 1
    }
  },
  "required": [
    "ids"
  ],
  "additionalProperties": false
} as const;
export const description={name:'read_materials',title:'读取世界资料',description:'根据条目描述判断本轮需要哪些世界书和角色资料，按 ID 读取正文。'};
const query=z.strictObject({ids:z.array(z.string().refine(s=>!!s.trim())).min(1)});
export function reader(items:(Material & {prompt:string})[]):ToolCandidate[] {
  if(!items.length)return [];
  const byId=new Map(items.map(i=>[i.id,i]));
  if(byId.size!==items.length||items.some(i=>!i.prompt.trim()||!i.load?.description?.trim()||i.load.mode!=='onDemand'))throw Error('BAD_CATALOG');
  const catalog=items.map(({id,name,kind,load})=>({id,name,kind,description:load!.description}));
  function result(raw:unknown,recent:readonly JsonObject[]=[]):ToolResult{
    const {ids}=query.parse(raw);
    const seen=new Set<string>();
    for(const {items} of recent){
      if(!Array.isArray(items))continue;
      for(const item of items)if(typeof item?.id==='string')seen.add(item.id);
    }
    const items=[];
    const text:string[]=[];
    for(const id of ids){
      if(seen.has(id))continue;
      seen.add(id);
      const entry=byId.get(id);
      if(!entry?.prompt.trim()){
        text.push(JSON.stringify({id,status:'unavailable'}));
        continue;
      }
      items.push({id,type:entry.kind,title:entry.name});
      text.push(format(entry,entry.prompt));
    }
    return {text:text.join('\n\n'),data:{items}};
  }
  return [{name:description.name,title:description.title,description:dump({...instructions,available_materials:catalog},{lineWidth:-1,noRefs:true}),parameters,
    recentResults:lookback,
    execute(args,signal,_id,recent){signal.throwIfAborted();return result(args,recent);},
    validateResult(value,args,recent){if(!isDeepStrictEqual(value,result(args,recent))) throw Error('INVALID_MATERIAL_RESULT');}}];
}
