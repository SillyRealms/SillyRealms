import {realpath} from 'node:fs/promises';
import {Readable} from 'node:stream';
import {ZipFile} from 'yazl';
import {pluginManifestJsonSchema,pluginSpec} from '@sillyrealms/contracts/plugin-manifest';
import {parseDeclaration,parseManifest,inspectPlugin,pluginComponentPaths,pluginLimits,validatePluginArchive} from '@sillyrealms/server/plugin-authoring';
import {buildRuntime,editorConfig,generateRuntime} from './runtime.mjs';
import {createMeter,files,inputFile,output,readInput} from './sources.mjs';

const usage='pnpm sr plugin <types | inspect | validate | build> [插件目录]';
const json=value=>JSON.stringify(value,null,2)+'\n';

async function archive(root,manifest,raw,measure){
  const entries=new Map();
  async function include(path){
    if(path==='manifest.json'||path===manifest.runtime?.path||entries.has(path))return;
    entries.set(path,await inputFile(root,path,measure));
  }
  for(const path of Object.values(manifest.locales??{}))await include(path);
  for(const {path} of manifest.agents??[])await include(path);
  if(manifest.icon)await include(manifest.icon);
  for(const dir of ['skills','assets','licenses','LICENSE','LICENSE.md','NOTICE','NOTICE.txt'])
    for await(const path of files(root,dir))await include(path);
  for(const path of pluginComponentPaths(root,measure))await include(path);
  if(manifest.runtime){
    const {path}=manifest.runtime;
    const text=await buildRuntime(root,manifest.runtime);
    const size=Buffer.byteLength(text);
    measure(path,size);
    entries.set(path,{size,open:()=>Readable.from([text])});
  }

  // Open only the entry currently being compressed and cap the ZIP as it arrives.
  const zip=new ZipFile();
  const mtime=new Date('2000-01-01T00:00:00Z');
  const fail=error=>zip.outputStream.destroy(error);
  zip.on('error',fail);
  zip.addBuffer(raw,'manifest.json',{mtime});
  let active;
  for(const path of [...entries.keys()].sort()){
    const file=entries.get(path);
    zip.addReadStreamLazy(path,{mtime,size:file.size},done=>{
      active=file.open();
      active.on('error',fail);
      done(null,active);
    });
  }
  zip.end();
  const chunks=[];
  let size=0;
  try{
    for await(const chunk of zip.outputStream){
      size+=chunk.length;
      if(size>pluginLimits.archive)throw Error('PLUGIN_SIZE_LIMIT');
      chunks.push(chunk);
    }
    return Buffer.concat(chunks,size);
  }finally{active?.destroy();}
}

export async function runPlugin(args){
  if(args.length===1&&args[0]==='--help'){console.log(usage);return;}
  const [command,dir='.']=args;
  if(args.length>2||!['types','inspect','validate','build'].includes(command)||dir.startsWith('-'))throw Error(usage);
  const root=await realpath(dir);
  const signal=AbortSignal.timeout(60_000);
  try{
    if(command==='inspect'){
      const {manifest,skills}=await inspectPlugin(root,signal);
      const {id,version,name,specVersion,minHostVersion,runtime,pages,pinned,agents,ui}=manifest;
      console.log(json({id,version,name,specVersion,minHostVersion,runtime,pages,pinned,agents,ui,skills}).trimEnd());
      return;
    }
    const measure=createMeter();
    const raw=await readInput(root,'manifest.json',measure);
    const declaration=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(raw));
    const manifest=command==='types'?parseDeclaration(declaration):parseManifest(declaration);
    const prefix='runtime/generated/';
    if(manifest.runtime?.path.startsWith(prefix))throw Error('Reserved generated directory (manifest.json: runtime.path)');
    if(command==='types'){
      if(manifest.minHostVersion)console.log('minHostVersion: '+manifest.minHostVersion);
      console.log(await output(root,prefix+'manifest.schema.json',json(pluginManifestJsonSchema())));
      console.log(await output(root,prefix+'tsconfig.json',json(editorConfig)));
      console.log(await output(root,prefix+'runtime.ts',generateRuntime(manifest.runtime)));
      return;
    }
    const bytes=await archive(root,manifest,raw,measure);
    await validatePluginArchive(bytes,signal);
    if(command==='validate'){console.log(manifest.id+' '+manifest.version+' OK');return;}
    const file=manifest.id.replace('/','--')+'-'+manifest.version+'.zip';
    console.log(await output(root,'dist/'+file,bytes));
  }catch(error){
    const message=error.message==='PLUGIN_SPEC_UNSUPPORTED'?'PLUGIN_SPEC_UNSUPPORTED (expected '+pluginSpec+')':error.message;
    throw Error([message,error.packageField,error.exportName,error.reason].filter(Boolean).join(' · '),{cause:error});
  }
}
