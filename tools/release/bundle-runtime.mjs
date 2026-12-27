import {execFileSync} from 'node:child_process';
import {cp,mkdir,readFile,rename,rm,writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {buildBranding} from './build-branding.mjs';
import {build} from 'esbuild';
import {load,dump} from 'js-yaml';

const root=fileURLToPath(new URL('../../',import.meta.url));
export async function bundleRuntime({content,entry,target}){
  await rm(content,{force:true,recursive:true});
  const runtime=join(content,'runtime');
  await mkdir(runtime,{recursive:true});
  const lock=load(await readFile(join(root,'pnpm-lock.yaml'),'utf8'));
  const dependencies={};
  const packages=['apps/server','packages/contracts','packages/sr-ui-compiler'];
  for(const pkg of packages)for(const [name,dep] of Object.entries(lock.importers[pkg].dependencies)){
    if(!dep.version.startsWith('link:'))dependencies[name]=dep;
  }
  const metadata={private:true,name:'sr-'+target,dependencies:Object.fromEntries(Object.entries(dependencies).map(([k,v])=>[k,v.specifier]))};
  const write=(file,item)=>writeFile(file,JSON.stringify(item,null,2)+'\n');
  await write(join(runtime,'package.json'),metadata);
  await writeFile(join(runtime,'pnpm-lock.yaml'),dump({...lock,importers:{'.':{dependencies}}},{noRefs:true}));
  execFileSync(process.execPath,[process.env.npm_execpath,'install','--ignore-workspace','--offline','--frozen-lockfile','--prod',
    '--ignore-scripts','--config.node-linker=hoisted'],{cwd:runtime,stdio:'inherit'});
  const modules=join(runtime,'node_modules');
  for(const path of ['.bin','.pnpm','.modules.yaml','.pnpm-workspace-state-v1.json'])await rm(join(modules,path),{recursive:true,force:true});
  for(const pkg of packages){
    const source=join(root,pkg);
    const {name,version,license,type,exports,dependencies}=JSON.parse(await readFile(join(source,'package.json'),'utf8'));
    const dest=join(modules,name);
    delete exports['./testing'];
    await cp(join(source,'dist'),join(dest,'dist'),{recursive:true});
    await cp(join(source,'LICENSE'),join(dest,'LICENSE'));
    await write(join(dest,'package.json'),{name,version,license,type,dependencies,exports:Object.fromEntries(Object.entries(exports).map(([id,e])=>[id,e.default]))});
  }
  if(target==='web'){
    // Preserve the installed server's relative paths, including the private bootstrap.
    await mkdir(join(content,'apps'),{recursive:true});
    await rename(join(modules,'@sillyrealms/server'),join(content,'apps/server'));
    await rename(modules,join(content,'node_modules'));
    await rm(runtime,{recursive:true});
    await cp(join(root,'apps/web/dist'),join(content,'apps/web/dist'),{recursive:true});
    for(const name of ['LICENSE','LICENSE.zh-CN.md','THIRD-PARTY-NOTICES.md'])await cp(join(root,name),join(content,name));
    await cp(join(root,'docs/release/web.md'),join(content,'README.md'));
    await write(join(content,'package.json'),{name:'sillyrealms-web',version:JSON.parse(await readFile(join(content,'apps/server/package.json'),'utf8')).version,
      private:true,engines:{node:'>=22.23.2'},scripts:{start:'node apps/server/dist/main/web.js'}});
    return;
  }
  await build({bundle:true,platform:'node',target:'node24',format:'esm',entryPoints:[entry],
    external:['@sillyrealms/server','@sillyrealms/contracts/*'],outfile:join(runtime,'service.mjs')});
  await writeFile(join(runtime,'service.cjs'),"import('./service.mjs').catch(error=>{console.error(error);process.exit(1)});\n");
  for(const name of ['host','frame'])await cp(join(root,'apps/web/dist',name),join(content,name),{recursive:true});
}

if(import.meta.main){
  const target=process.argv[2];
  if(target==='web'){
    const {version}=JSON.parse(await readFile(join(root,'apps/web/package.json'),'utf8'));
    if(!/^\d+\.\d+\.\d+(-beta(?:\.[1-9]\d*)?)?$/.test(version))throw Error('INVALID_WEB_VERSION');
    const dir=join(root,'dist/release'),name='SillyRealms-'+version+'-web';
    await bundleRuntime({content:join(dir,name),target});
    execFileSync('tar',['-czf',name+'.tar.gz',name],{cwd:dir,env:{...process.env,COPYFILE_DISABLE:'1'}});
  }else{
    if(!['desktop','android'].includes(target))throw Error('UNKNOWN_TARGET');
    const desktop=target==='desktop';
    const app=join(root,'apps',target);
    buildBranding(target,join(app,desktop?'dist/app':'build/branding'));
    await bundleRuntime({content:join(app,desktop?'dist':'build','content'),
      entry:join(app,desktop?'src':'runtime','service.ts'),target});
  }
}
