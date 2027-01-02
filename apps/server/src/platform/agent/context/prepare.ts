import {providerKey,type ProviderRef} from '@sillyrealms/contracts/plugin';
import type {Span} from '@sillyrealms/contracts/observation';
import {z} from 'zod';
import {renderTemplates,type MaterialBody,type Missing,type Read} from '../../../infra/templates/index.js';
import type {AgentDefinition} from '../definition.js';
import type {ContextEntry} from '../history.js';
import type {Message,User} from '../model.js';
import type {Bound,RenderBodies} from '../capabilities.js';
import {copyJson,type JsonObject} from '../values.js';

const text=z.string().refine(s=>!!s.trim());
const contribution=z.strictObject({
  key:text.refine(s=>s===s.trim()),title:text,detail:z.string().optional(),
  content:text,retention:z.enum(['temporary','history']),dedup:z.boolean().optional(),
});
export type Prepared={contextProviders:ProviderRef[];instructions:Message[];contributions:{entry:ContextEntry;keep:boolean;dedup:boolean;provider:ProviderRef;index:number}[];input:User};

export async function prepare(def:AgentDefinition,{scope,diagnostics,byId,invoke}:Bound,span?:Span):Promise<Prepared>{
  const variables:Record<string,JsonObject>=Object.create(null);
  const data:Record<string,JsonObject>={variables};
  const bodies:MaterialBody[]=[];
  const selected=[...byId.values()];
  for(const p of selected) {
    const result=await invoke(p,'variables',async local=>{
      const value=await p.variables!(local);
      const obj=p.provider.providerType==='world'?structuredClone(value):copyJson(value);
      if(!obj || Array.isArray(obj) || typeof obj!=='object' ||
        Object.keys(obj).some(k=>!/^[a-zA-Z][a-zA-Z_0-9]*$/.test(k))) throw Error('INVALID_VARIABLES');
      return obj;
    });
    if(result&&p.variablePath) {
      const [root,id]=p.variablePath;
      if(id)variables[id]=result;
      else if(!root)Object.assign(data,result);
      else data[root]=result;
      for(const b of p.bodies??[]) if(b.path)
        bodies.push({id:JSON.stringify([p.provider,b.key]),prompt:b.prompt,path:b.path,...b.nodeIds&&{nodeIds:b.nodeIds}});
    }
  }
  const reads:Read[]=[];
  const onRead=span?(read:Read)=>{if(reads.length<1024)reads.push(read);}:undefined;
  const seen=new Set<string>();
  const absentRoots=new Set(def.plugins
    .filter(providerId=>!byId.has(providerKey({providerType:'plugin',providerId})))
    .map(id=>'variables['+JSON.stringify(id)+']'));
  const missing=(issue:Missing)=>{
    const key=JSON.stringify(issue);
    if(seen.has(key)) return;
    seen.add(key);
    diagnostics.push({event:'variable.missing',...issue});
    span?.put('missing',{issue,reads});
    // The renderer omits the affected interpolation. Bound providers still owe every required field.
    if(absentRoots.has(issue.missingAt))return;
    throw Object.assign(Error('TEMPLATE_VARIABLE_MISSING '+key),{code:'TEMPLATE_VARIABLE_MISSING',issue,location:[issue.nodeId,issue.bodyId,issue.line+':'+issue.column,issue.variable,issue.missingAt]});
  };
  const nodes=def.instructions.filter(n=>n.enabled!==false).map(n=>({id:n.id,prompt:n.content}));
  span?.put('variables',{variables});
  const rendered=await renderTemplates({nodes,data,bodies},scope.signal,missing,onRead);
  span?.put('instructions',{nodes,rendered,missing:[...seen]});
  const instructions:Message[]=[];
  rendered.forEach((content,i)=>{
    diagnostics.push({event:'instruction',id:nodes[i]!.id,bytes:Buffer.byteLength(content)});
    if(content.trim()) instructions.push({role:'system',content,timestamp:Date.now()});
  });
  const contextProviders:ProviderRef[]=[];
  const contributions:Prepared['contributions']=[];
  for(const p of selected) {
    const render:RenderBodies=async(keys,signal)=>{
      const bodyNodes=keys.map(key=>{
        const body=p.bodies?.find(b=>b.key===key);
        if(!body) throw Error('INVALID_BODY');
        return {id:JSON.stringify([p.provider,key]),prompt:body.prompt};
      });
      return renderTemplates({nodes:bodyNodes,data,bodies,scope:'material'},AbortSignal.any([scope.signal,signal]),missing,onRead);
    };
    const rows=await invoke(p,'dynamicContext',async local=>contribution.array().parse(
      copyJson(await p.dynamicContext!(local,p.bodies?render:undefined,
        (id,decision)=>diagnostics.push({event:'context.selection',provider:p.provider,id,decision})))));
    if(!rows) continue;
    contextProviders.push(p.provider);
    for(const [index,{key,title,detail,retention,content,dedup=false}] of rows.entries()) {
      const message:User={role:'user',content,timestamp:Date.now()};
      diagnostics.push({event:'contribution',provider:p.provider,retention,bytes:Buffer.byteLength(content)});
      contributions.push({provider:p.provider,index,dedup,keep:retention==='history',
        entry:{type:'context',provider:p.provider,payload:{key,title,...detail?.trim()&&{detail},message}}});
    }
  }
  span?.put('reads',reads);
  return {contextProviders,instructions,contributions,input:{role:'user',content:scope.input,timestamp:Date.now()}};
}
