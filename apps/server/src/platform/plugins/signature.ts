import {z} from 'zod';
import {createScript} from '../../infra/script/index.js';
import type {Package} from './files.js';

const keys=z.array(z.string());
const signature=z.strictObject({variables:z.literal(true).optional(),dynamicContext:z.literal(true).optional(),tools:keys.optional(),hooks:keys.optional()});
function equal(a:string[],b:string[]){
  if(a.length!==b.length||!a.every(item=>b.includes(item)))throw Error('PLUGIN_DECLARATION_MISMATCH');
}
export async function inspectScript({manifest:{runtime,id:bundleId},script}:Package,signal:AbortSignal) {
  if(!runtime)return;
  if(!script?.trim())throw Error('SCRIPT_MISSING');
  const vm=createScript(script);
  try{
    const result=signature.parse(await vm.call({path:[],signal}));
    if(!!result.variables!==!!runtime.variables||!!result.dynamicContext!==!!runtime.dynamicContext)
      throw Object.assign(Error('PLUGIN_DECLARATION_MISMATCH'),{packageField:bundleId+'.runtime'});
    equal(result.tools??[],runtime.tools?.map(t=>t.name)??[]);
    equal(result.hooks??[],runtime.hooks??[]);
  }finally{await vm.close();}
}
