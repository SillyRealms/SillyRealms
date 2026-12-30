import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {pluginComponents} from '@sillyrealms/ui-compiler/allowed';
import {discover} from '../skills/index.js';
import {pluginLimits,stagePackage} from './archive.js';
import {openPackage} from './files.js';
import {inspectScript} from './signature.js';
import {parseDeclaration} from './manifest.js';

export {pluginLimits,parseDeclaration};
export {parseManifest} from './manifest.js';

// Count a shared component or JSON dependency only once, before its first read.
export function createMeter(){
  const sizes=new Map<string,number>();
  let total=0;
  return (path:string,size:number)=>{
    const previous=sizes.get(path);
    if(previous!==undefined){
      if(previous!==size)throw Error('PLUGIN_SOURCE_CHANGED');
      return;
    }
    if(sizes.size>=pluginLimits.entries||size>pluginLimits.bytes-total||
      (path==='manifest.json'||path.endsWith('/manifest.json'))&&size>pluginLimits.manifest)
      throw Object.assign(Error('PLUGIN_SIZE_LIMIT'),{packageField:path});
    sizes.set(path,size);
    total+=size;
  };
}

// Include exactly the components and JSON imports that the host resolves.
export function pluginComponentPaths(root:string,measure=createMeter()){
  const {manifest,source:read}=openPackage(root,{measure});
  const paths=new Set<string>();
  const source=(path:string)=>{paths.add(path);return read(path);};
  if(manifest.ui?.components)pluginComponents(manifest.ui.components,source);
  for(const path of Object.values(manifest.pages??{}))if(path)pluginComponents([{id:'Page',path}],source);
  return [...paths];
}

// Reading the catalog must also work before runtime/main.js has been built.
export async function inspectPlugin(root:string,signal:AbortSignal){
  const {manifest,view}=openPackage(root,{parse:parseDeclaration,measure:createMeter()});
  const skills=await discover(view,manifest.id,manifest.version,signal);
  return {manifest,skills:skills.map(({name,description,disableModelInvocation})=>({name,description,disableModelInvocation}))};
}

/** Run the installer's static checks before evaluating only the entry in QuickJS. */
export async function validatePluginArchive(bytes:Uint8Array,signal:AbortSignal){
  const root=await mkdtemp(join(tmpdir(),'sr-plugin-check-'));
  try{
    const stage=await stagePackage(root,bytes,signal);
    try{
      await inspectScript(stage.candidate,signal);
      return stage.candidate.manifest;
    }finally{await stage.cleanup();}
  }finally{await rm(root,{recursive:true,force:true});}
}
