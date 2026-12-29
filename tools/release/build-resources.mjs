import {preinstalledPlugin,verifySnapshot,verifyActionSuggestions} from '@sillyrealms/server/preinstall';
import {resourceIndex,narrativeTemplate,checkThemePackage} from '@sillyrealms/server/resources';
import {readFile,readdir,mkdir,writeFile,rename,rm,mkdtemp,lstat} from 'node:fs/promises';
import {join,relative,sep,dirname,resolve} from 'node:path';
import {createHash} from 'node:crypto';
import {ZipFile} from 'yazl';
import {buffer} from 'node:stream/consumers';
import assert from 'node:assert/strict';

const json=async path=>JSON.parse(await readFile(path,'utf8'));
const hash=data=>createHash('sha256').update(data).digest('hex');
const text=value=>JSON.stringify(value,null,2)+'\n';
const output=resolve('apps/server/dist/bootstrap');
function segment(name){
  assert.equal(typeof name,'string');
  assert.match(name,/^[a-zA-Z0-9][a-zA-Z0-9._-]*$/);
  return name;
}
async function archive(root){
  const zip=new ZipFile(),body=buffer(zip.outputStream),files={};
  const entries=await readdir(root,{recursive:true,withFileTypes:true});
  const names=entries.filter(e=>!e.isDirectory()).map(e=>{
    assert.ok(e.isFile(),'Unexpected file '+e.name);
    return join(e.parentPath,e.name);
  }).sort();
  for(const file of names){
    const name=relative(root,file).split(sep).join('/').replace(/(\.(?:c?js|tsx))\.txt$/,'$1');
    assert.ok(!Object.hasOwn(files,name),'Duplicate '+name);
    const data=await readFile(file);
    zip.addBuffer(data,name,{mtime:new Date(2000,0,1),mode:0o100644,forceDosTimestamp:true});
    files[name]=hash(data);
  }
  zip.end();
  return {bytes:await body,files};
}
export async function emitResources(root,dest){
  const manifest=await json(join(root,'manifest.json'));
  assert.deepEqual(Object.keys(manifest).sort(),['builtin','preinstall']);
  assert.deepEqual(Object.keys(manifest.builtin).sort(),['templates','themes']);
  assert.deepEqual(Object.keys(manifest.preinstall).sort(),['plugins','worlds']);
  assert.equal(manifest.builtin.templates.length,1);
  const themes=[],worlds=[],preinstalledPlugins=[];
  async function source(group,entry){
    const path=join(root,group,segment(entry.source));
    assert.ok(!(await lstat(path)).isSymbolicLink(),path);
    return path;
  }
  async function emit(group,file,bytes){
    const dir=join(dest,group);
    await mkdir(dir,{recursive:true});
    await writeFile(join(dir,segment(file)),bytes,{flag:'wx'});
    return {file,sha256:hash(bytes)};
  }
  const templateBytes=await readFile(await source('builtin/templates',manifest.builtin.templates[0]));
  const {id,version}=narrativeTemplate(JSON.parse(templateBytes));
  const template={id,version,...await emit('builtin/templates',id+'.json',templateBytes)};
  for(const entry of manifest.builtin.themes){
    const {bytes,files}=await archive(await source('builtin/themes',entry));
    const {id,mode,version}=await checkThemePackage(bytes);
    if(entry.defaultFor!==undefined)assert.equal(entry.defaultFor,mode);
    themes.push({id,version,defaultFor:entry.defaultFor,files,...await emit('builtin/themes',id+'.zip',bytes)});
  }
  for(const entry of manifest.preinstall.worlds){
    const path=await source('preinstall/worlds',entry);
    const {bytes}=await archive(path);
    const info=await json(join(path,'world.json'));
    assert.ok(info.specVersion==='1.0'&&!Object.hasOwn(info,'spec_version'));
    const {id,name,publication}=info.data;
    worlds.push({id,name,version:publication.release.version,...await emit('preinstall/worlds',id+'.zip',bytes)});
  }
  for(const entry of manifest.preinstall.plugins){
    const {source:file,...lock}=entry;
    const item=preinstalledPlugin.parse({...lock,file});
    const bytes=await readFile(await source('preinstall/plugins',entry));
    await (item.id==='sillyrealms/action-suggestions'?verifyActionSuggestions:verifySnapshot)(item,bytes);
    await emit('preinstall/plugins',file,bytes);
    preinstalledPlugins.push(item);
  }
  const index=resourceIndex.parse({schemaVersion:2,template,themes,worlds,preinstalledPlugins});
  await writeFile(join(dest,'index.json'),text(index));
  const app=(await json('apps/server/package.json')).version;
  assert.equal(app,(await json('apps/web/package.json')).version);
  await writeFile(join(dest,'build.json'),text({version:app}));
}
if(import.meta.main){
  const stage=await mkdtemp(join(dirname(output),'.resources-'));
  try{
    await emitResources(resolve('distribution'),stage);
    await rm(output,{recursive:true,force:true});
    await rename(stage,output);
  }finally{await rm(stage,{recursive:true,force:true});}
}
