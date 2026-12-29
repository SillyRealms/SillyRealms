import {createScript} from '../../infra/script/index.js';
import type {Package} from './files.js';

function record(value:unknown):value is Record<string,unknown>{
  return !!value&&typeof value==='object'&&!Array.isArray(value);
}

const errors={
  'Missing handler':'missing','Duplicate handler':'duplicate','Undeclared handler':'undeclared',
  'Expected a function for':'notFunction','Setup is closed. Cannot bind':'invalid',
} as const;
type Reason=typeof errors[keyof typeof errors];

export async function inspectScript({manifest:{runtime,id},script}:Pick<Package,'manifest'|'script'>,signal:AbortSignal) {
  if(!runtime)return;
  const root=id+'.manifest.json.runtime';
  if(!script?.trim())throw Object.assign(Error('SCRIPT_MISSING'),{packageField:root+'.path'});
  const declared=new Map<string,string>();
  if(runtime.variables)declared.set('variables','variables');
  if(runtime.dynamicContext)declared.set('dynamicContext','dynamicContext');
  runtime.tools?.forEach(({name},index)=>declared.set('tools.'+name,'tools['+index+'].name'));
  runtime.hooks?.forEach((name,index)=>declared.set('hooks.'+name,'hooks['+index+']'));

  function mismatch(exportName:string,reason:Reason,field=declared.get(exportName)??exportName.split('.')[0]):never{
    const path=field?.replace(/\[(\d+)\]/g,'.$1');
    throw Object.assign(Error('PLUGIN_DECLARATION_MISMATCH'),{
      packageField:path?root+'.'+path:root,exportName:exportName.replace(/[\x00-\x1f\x7f-\x9f]/g,'?').slice(0,200),reason,
    });
  }

  // The entry is untrusted. Reconstruct diagnostics only for a known SDK error
  // with the exact name and manifest position expected by the installed host.
  function setupFailure(error:unknown):never{
    if(!record(error)||error.name!=='SetupError'||typeof error.message!=='string')throw error;
    const message=error.message;
    const match=/^(.+?) (variables|dynamicContext|(?:tools|hooks)\.[A-Za-z][\w-]*(?:\.[\w-]+)*) at manifest\.json: runtime\.(.+)$/.exec(message);
    if(match&&Object.hasOwn(errors,match[1]!)){
      const reason=errors[match[1] as keyof typeof errors];
      const name=match[2]!,path=declared.get(name);
      if(reason==='undeclared'){
        if(!path&&match[3]===name.split('.')[0])mismatch(name,reason);
      }else if(path&&match[3]===path)mismatch(name,reason);
    }
    if(message==='Runtime setup must be synchronous and return nothing')mismatch('setup','invalid','path');
    throw Object.assign(Error('SCRIPT_FAILED'),{packageField:root+'.path'});
  }

  const vm=createScript(script);
  try{
    const result=await vm.call({path:[],signal,captureError:true}).catch(setupFailure);
    if(!record(result))mismatch('PluginEntry','invalid','path');
    function check(name:string,callable:unknown){
      if(!declared.has(name))mismatch(name,'undeclared');
      if(callable!==true)mismatch(name,'notFunction');
      declared.delete(name);
    }
    for(const [group,value] of Object.entries(result)){
      if(group==='variables'||group==='dynamicContext')check(group,value);
      else if(group==='hooks'||group==='tools'){
        if(!record(value))mismatch(group,'invalid');
        const handlers=Object.entries(value);
        if(!runtime[group]&&!handlers.length)mismatch(group,'undeclared');
        for(const [name,callable] of handlers)check(group+'.'+name,callable);
      }else mismatch(group,'undeclared','');
    }
    for(const name of declared.keys())mismatch(name,'missing');
  }finally{await vm.close();}
}
