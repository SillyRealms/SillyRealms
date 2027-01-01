import {ZipFile} from '@sillyrealms/server/testing';
import {buffer} from 'node:stream/consumers';
import {createHash} from 'node:crypto';
import {cp,mkdir,readFile,rename,rm,stat,writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {expect,it,onTestFinished} from 'vitest';
import {card} from './fixtures/world.js';
import {launch,start} from './fixtures/server.js';

const read=async(file:string)=>JSON.parse(await readFile(file,'utf8'));
const digest=(text:string)=>createHash('sha256').update(text).digest('hex');
const empty={schemaVersion:1,pending:{plugins:[],worlds:[]}};
async function boot(options:Awaited<ReturnType<typeof launch>>){
  const server=await start(options);
  onTestFinished(server.close);
  async function call(path:string,method='GET',body?:object){
    const response=await server.fetch(new Request('http://localhost/api/v1/'+path,{method,
      ...body&&{headers:{'content-type':'application/json'},body:JSON.stringify(body)}}));
    const result=JSON.parse(await response.text());
    expect(result.success,path+' '+result.errorCode).toBe(true);
    return result.data;
  }
  return {call,close:server.close};
}

it('keeps edited narrative on upgrade, uses the new read-only template for drafts and explicit reset',async()=>{
  const options=await launch();
  const base='agent-definitions/',item=base+'items/narrative';
  const a=await boot(options);
  const before=await a.call(item);
  const edited=await a.call(item,'PUT',{expectedRevision:before.revision,expectedReferenceCount:before.referenceCount,
    definition:{...before.definition,instructions:[{id:'mine',content:'my changes'}]}});
  const copy=await a.call(item+'/copy','POST',{});
  await a.call('app-settings','PATCH',{defaultAgentId:copy.definition.id});
  await a.close();
  const index=join(options.assetRoot,'index.json'),data=await read(index);
  const file=join(options.assetRoot,'builtin/templates',data.template.file);
  const instructions=[{id:'new',content:'new release'}];
  const body=JSON.stringify({...await read(file),version:'2.0.0',useWorld:true,instructions});
  await writeFile(file,body);
  await writeFile(index,JSON.stringify({...data,template:{...data.template,version:'2.0.0',sha256:digest(body)}}));
  const b=await boot(options);
  const draft=await b.call(base+'template');
  expect(Object.keys(draft).sort()).toEqual(['context','instructions','plugins','specVersion','useWorld']);
  expect(draft).toMatchObject({specVersion:'1.1',plugins:[],useWorld:true});
  expect(draft.instructions).toEqual(instructions);
  expect((await b.call('app-settings')).defaultAgentId).toBe(copy.definition.id);
  expect((await b.call(base+'items/'+copy.definition.id)).definition).toEqual(copy.definition);
  const current=await b.call(item);
  expect(current).toMatchObject({definition:edited.definition,revision:edited.revision,deletable:false});
  const reset=await b.call(item+'/reset','POST',{expectedRevision:current.revision,expectedReferenceCount:current.referenceCount});
  expect(reset.definition).toEqual({...draft,id:'narrative',name:'标准叙事'});
  await expect(stat(join(options.dataRoot,'templates'))).rejects.toMatchObject({code:'ENOENT'});
});

it('installs every locked GitHub release offline and preserves independent plugin choices across restarts',async()=>{
  const options=await launch();
  await cp('apps/server/dist/bootstrap',options.assetRoot,{recursive:true});
  const locked:{id:string;version:string;repository:string;commit?:string;releaseId?:string;assetId?:string;sha256:string}[]=(await read('distribution/manifest.json')).preinstall.plugins;
  const expected=locked.map(({id,version,repository,commit,releaseId,assetId,sha256})=>({
    id,version,source:'github',github:commit?{repository,commit}:{repository,releaseId,assetId,sha256},enabled:false,error:null,
  })).sort((a,b)=>a.id<b.id?-1:1);
  const first=await boot(options);
  const installed=(await first.call('plugins')).items;
  expect(installed).toMatchObject(expected);
  for(const item of expected){
    await first.call('plugins/'+item.id+'/enabled','PATCH',{enabled:true});
    item.enabled=true;
    expect((await first.call('plugins')).items).toMatchObject(expected);
  }
  const {id,installationRevision}=installed[0];
  await first.call('plugins/'+id+'/uninstall','POST',{installationRevision,deleteData:false});
  await first.close();
  const second=await boot(options);
  expect((await second.call('plugins')).items).toMatchObject(expected.slice(1));
  expect((await second.call('agent-definitions/items/narrative')).definition.plugins).toEqual([]);
});

it('repairs installed themes and companion CSS without reopening completed archives or restoring a deleted world',async()=>{
  const options=await launch();
  await cp('apps/server/dist/bootstrap',options.assetRoot,{recursive:true});
  const {dataRoot,assetRoot}=options;
  const a=await boot(options);
  const record=join(dataRoot,'initialization.json');
  expect(await read(record)).toEqual(empty);
  const world=(await read(join(assetRoot,'index.json'))).worlds[0];
  await a.call('worlds/'+world.id,'DELETE',{expectedSessionCount:0});
  await a.close();
  const white=join(dataRoot,'styles/themes/warm-white/manifest.json');
  const gray=join(dataRoot,'styles/themes/neutral-gray/theme.css');
  const style=join(dataRoot,'styles/markdown/theme-cream-wild-pixel-classic.css');
  const original=await read(white),css=await readFile(style,'utf8'),time=(await stat(gray)).mtimeMs;
  await writeFile(white,'{');
  await rm(style);
  await rm(join(assetRoot,'preinstall'),{recursive:true});
  await rm(join(assetRoot,'builtin/themes/neutral-gray.zip'));
  const b=await boot(options);
  expect((await b.call('worlds')).items).toEqual([]);
  expect(await read(white)).toEqual(original);
  expect(await readFile(style,'utf8')).toBe(css);
  expect((await stat(gray)).mtimeMs).toBe(time);
  await b.close();
  await rm(record);
  await cp('apps/server/dist/bootstrap',assetRoot,{recursive:true});
  const c=await boot(options);
  expect((await c.call('worlds')).items).toEqual([]);
  await expect(stat(record)).rejects.toMatchObject({code:'ENOENT'});
});

it.each(['snapshot','database','published','record'])('resumes after interruption at %s with only the original tasks',async point=>{
  const options=await launch();
  const {dataRoot,assetRoot}=options;
  const stage=join(dataRoot,'.sr-creating'),snapshot=join(stage,'initialization.json');
  await mkdir(stage,{recursive:true,mode:0o700});
  await writeFile(snapshot,JSON.stringify(empty));
  if(point!=='snapshot'){
    const source=await launch();
    await (await boot(source)).close();
    await cp(join(source.dataRoot,'application.sqlite'),join(point==='database'?stage:dataRoot,'application.sqlite'));
  }
  if(point==='record')await rename(snapshot,join(dataRoot,'initialization.json'));
  await cp('apps/server/dist/bootstrap',assetRoot,{recursive:true});
  const server=await boot(options);
  expect((await server.call('worlds')).items).toEqual([]);
  expect(await read(join(dataRoot,'initialization.json'))).toEqual(empty);
  await expect(stat(stage)).rejects.toMatchObject({code:'ENOENT'});
  await expect(start(options)).rejects.toThrow('DATA_ROOT_BUSY');
});

it('replaces a theme and its optional style together, rolling back failed integrity checks',async()=>{
  const options=await launch();
  const {dataRoot,assetRoot}=options;
  const dir=join(dataRoot,'styles/themes/warm-white');
  const file=join(dir,'manifest.json'),style=join(dataRoot,'styles/markdown/theme-warm-white.css');
  const index=join(assetRoot,'index.json'),release=await read(index);
  const theme=release.themes.find((t:{id:string})=>t.id==='warm-white');
  await (await boot(options)).close();
  const manifest=await read(file),css=await readFile(join(dir,'theme.css'),'utf8');
  async function change(version:string,reading?:string,fail=false){
    const zip=new ZipFile(),content=buffer(zip.outputStream);
    const files={'manifest.json':JSON.stringify({...manifest,version}),'theme.css':css,...reading&&{'reading.css':reading}};
    for(const [name,text] of Object.entries(files))zip.addBuffer(Buffer.from(text),name);
    zip.end();
    const bytes=await content;
    await writeFile(join(assetRoot,'builtin/themes',theme.file),bytes);
    theme.files=Object.fromEntries(Object.entries(files).map(([key,text])=>[key,digest(text)]));
    theme.version=version;
    theme.sha256=createHash('sha256').update(bytes).digest('hex');
    if(fail)theme.files['theme.css']='0'.repeat(64);
    await writeFile(index,JSON.stringify(release));
  }
  const reading=await readFile('distribution/builtin/themes/cream/reading.css','utf8');
  await change('2.0.0',reading);
  await (await boot(options)).close();
  expect((await read(file)).version).toBe('2.0.0');
  expect(await readFile(style,'utf8')).toBe(reading);
  await change('2.1.0',reading+'\n',true);
  await expect(start(options)).rejects.toThrow('BUILTIN_THEME_INTEGRITY');
  expect((await read(file)).version).toBe('2.0.0');
  expect(await readFile(style,'utf8')).toBe(reading);
  await change('3.0.0');
  await (await boot(options)).close();
  await expect(stat(style)).rejects.toMatchObject({code:'ENOENT'});
  expect((await read(file)).version).toBe('3.0.0');
});

it('preserves foreign files in interrupted creation and never claims a nonempty database',async()=>{
  const options=await launch();
  const stage=join(options.dataRoot,'.sr-creating'),db=join(stage,'application.sqlite');
  await mkdir(stage,{recursive:true,mode:0o700});
  await writeFile(join(stage,'initialization.json'),JSON.stringify(empty));
  await writeFile(db,'foreign');
  await expect(start(options)).rejects.toThrow();
  expect(await readFile(db,'utf8')).toBe('foreign');
  await expect(stat(join(options.dataRoot,'application.sqlite'))).rejects.toMatchObject({code:'ENOENT'});
});

it('leaves obsolete JSON layouts untouched across restarts',async()=>{
  const options=await launch();
  const server=await boot(options);
  const current=await server.call('worlds/import','POST',card());
  await server.close();
  const root=join(options.dataRoot,'worlds','demo');
  await mkdir(join(root,'source'));
  await rename(join(root,'1.0.0'),join(root,'package'));
  await rename(join(root,'package','world.json'),join(root,'source','original.json'));
  for(let step=0;step<2;step++){
    const next=await boot(options);
    expect(await next.call('worlds/demo')).toMatchObject({revision:current.revision,id:'demo'});
    expect(await read(join(root,'source','original.json'))).toEqual(card());
    await expect(stat(join(root,'1.0.0'))).rejects.toMatchObject({code:'ENOENT'});
    await next.close();
  }
});

it('does not rebuild a database over an existing initialization record',async()=>{
  const options=await launch();
  const record=join(options.dataRoot,'initialization.json');
  await mkdir(options.dataRoot);
  await writeFile(record,JSON.stringify(empty));
  await expect(start(options)).rejects.toThrow('FOREIGN_DATA_ROOT');
  expect(await read(record)).toEqual(empty);
  await expect(stat(join(options.dataRoot,'application.sqlite'))).rejects.toMatchObject({code:'ENOENT'});
});
