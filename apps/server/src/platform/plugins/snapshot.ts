import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {download,installationSource} from './github.js';
import {inspectScript} from './signature.js';
import {preinstalledPlugin,stagePreinstall} from './preinstall.js';
export {preinstalledPlugin} from './preinstall.js';

// Distribution tooling validates exactly the same archive as the offline installer.
type Snapshot=Parameters<typeof stagePreinstall>[1];
async function verify(item:Snapshot,input:Uint8Array,actionSuggestions:boolean){
  const root=await mkdtemp(join(tmpdir(),'sr-snapshot-'));
  try{
    const signal=AbortSignal.timeout(60_000);
    const stage=await stagePreinstall(root,preinstalledPlugin.parse(item),input,signal);
    try{
      const {manifest,agents}=stage.candidate;
      await inspectScript(stage.candidate,signal);
      if(actionSuggestions){
        const definition=agents.get('suggestions');
        if(manifest.id!=='sillyrealms/action-suggestions'||!definition||definition.useWorld||definition.plugins.length||
          manifest.agents?.some(a=>a.id==='suggestions'&&a.install))throw Error('INVALID_ACTION_SUGGESTIONS');
      }
      return manifest;
    }finally{await stage.cleanup();}
  }finally{await rm(root,{recursive:true,force:true});}
}

export const verifySnapshot=(item:Snapshot,input:Uint8Array)=>verify(item,input,false);
export const verifyActionSuggestions=(item:Snapshot,input:Uint8Array)=>verify(item,input,true);

export async function fetchSnapshot(repository:string){
  const signal=AbortSignal.timeout(120_000);
  const release=await installationSource(repository,signal);
  const {github,id,version}=release;
  const chunks:Buffer[]=[];
  let size=0;
  for await(const chunk of await download(release,signal)){
    size+=chunk.length;
    if(size>release.size)throw Error('PLUGIN_DIGEST_MISMATCH');
    chunks.push(chunk);
  }
  if(size!==release.size)throw Error('PLUGIN_DIGEST_MISMATCH');
  const bytes=Buffer.concat(chunks);
  const item=preinstalledPlugin.parse({...github,id,version,file:id.replace('/','--')+'.zip'});
  await verifySnapshot(item,bytes);
  return {item,bytes};
}
