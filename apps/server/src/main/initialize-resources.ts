import {join} from 'node:path';
import {createHash} from 'node:crypto';
import {bootstrapAssets} from '../infra/bootstrap-assets/index.js';
import {narrativeTemplate,resourceIndex} from './resources.js';
import {prepareWorkspace,worklist} from '../platform/initialization/index.js';
import {syncThemes} from '../platform/appearance/index.js';
import {bootstrap} from './bootstrap.js';

export async function openWorkspace(root:string,progress?:(phase:string)=>void,assets=join(import.meta.dirname,'../bootstrap')){
  progress?.('初始化工作区');
  const files=await bootstrapAssets(assets,root);
  const manifest=resourceIndex.parse(await files.json('index.json'));
  async function verified(group:string,entry:{file:string;sha256:string}){
    const bytes=await files.bytes(...group.split('/'),entry.file);
    if(createHash('sha256').update(bytes).digest('hex')!==entry.sha256)throw Error('RESOURCE_DIGEST_MISMATCH');
    return bytes;
  }
  const template=narrativeTemplate(JSON.parse((await verified('builtin/templates',manifest.template)).toString('utf8')));
  if(template.id!==manifest.template.id||template.version!==manifest.template.version)throw Error('INVALID_STANDARD');
  const db=await bootstrap(root,prepareWorkspace(root,{
    plugins:manifest.preinstalledPlugins.map(p=>p.id),worlds:manifest.worlds.map(w=>w.id),
  }));
  try{
    progress?.('检查内置资源');
    const themes=manifest.themes.map(t=>({...t,open:()=>verified('builtin/themes',t)}));
    await syncThemes(root,themes);
    const tasks=worklist(root);
    const preinstalled=manifest.preinstalledPlugins.map(p=>({...p,open:()=>files.stream('preinstall','plugins',p.file)}));
    const packages=manifest.plugins.map(p=>({...p,open:()=>files.stream('builtin','plugins',p.file)}));
    return {db,themes,preinstalled,packages,standard:template.standard,tasks,
      async install(plugin:(id:string)=>Promise<void>,world:{
        hasCandidate:(id:string,name:string)=>boolean;
        builtin:(input:{format:'zip';bytes:Buffer},expected:{id:string;name:string})=>Promise<unknown>;
      }){
        progress?.('检查预装资源');
        await tasks.run('plugins',plugin);
        await tasks.run('worlds',async id=>{
          const entry=manifest.worlds.find(w=>w.id===id);
          if(!entry||world.hasCandidate(id,entry.name))return;
          await world.builtin({format:'zip',bytes:await verified('preinstall/worlds',entry)},entry);
        });
      }};
  }catch(error){db.close();throw error;}
}
