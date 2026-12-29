import {expect,it} from 'vitest';
import {mkdir,readFile,readdir,rename,symlink,writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {buffer} from 'node:stream/consumers';
import {createFiles,parseCard,ZipFile} from '@sillyrealms/server/testing';
import {card,choice,conflict,json,world} from './fixtures/world.js';

async function bundle(version:string,label:string,extra=false){
  const c=card();
  c.data.publication.release.version=version;
  c.data.publication.release.notes=label;
  const ui={style:'sr-asset://assets/theme.css',components:[{id:'Scene',path:'sr-asset://components/Scene.tsx'}],
    slots:[{id:'scene',slot:'header',name:'Scene',component:'Scene'}]};
  const zip=new ZipFile();
  zip.addBuffer(json({...c,data:{...c.data,ui}}).bytes,'world.json');
  zip.addBuffer(Buffer.from(label),'assets/item.txt');
  if(extra)zip.addBuffer(Buffer.from('obsolete'),'assets/old.txt');
  zip.addBuffer(Buffer.from('[data-sr-stage]{color:'+label+'}'),'assets/theme.css');
  zip.addBuffer(Buffer.from('export default ()=>"'+label+'"'),'components/Scene.tsx');
  zip.end();
  return {format:'zip' as const,bytes:await buffer(zip.outputStream)};
}

it('selects the last installed release across upgrades, downgrades and reinstalls, including after export',async()=>{
  const {root,library,read,store}=await world();
  const dir=join(root,'worlds','demo');
  await library.import(json(card()));
  for(const [version,color] of [['2.0.0','blue'],['1.2.0','red'],['2.0.0','green'],['1.2.0','black']] as const){
    const input=await bundle(version,color,color==='red');
    const {token}=await conflict(library.import(input));
    await library.import(input,{token,action:'replace',targetId:'demo'});
    expect(library.page().items).toHaveLength(1);
    expect(library.versions.get('demo').currentVersion).toBe(version);
    expect(store.worlds.content('demo').data.publication.release.notes).toBe(color);
    expect(await readFile((await library.asset('demo','assets/item.txt')).path,'utf8')).toBe(color);
    const item=await read.directory('demo');
    expect(item).toMatchObject({providerType:'world',providerId:'demo',name:'demo',version:String(read.revision('demo')),
      components:[{id:'Scene',path:'components/Scene.tsx'}],slots:[{id:'scene',component:'Scene'}]});
    expect(item?.style).toContain(color);
    expect((await read.components('demo',['Scene']))[0]!.files['components/Scene.tsx']).toContain(color);
  }
  expect((await readdir(dir)).sort()).toEqual(['1.0.0','1.2.0','2.0.0']);
  expect(await readdir(join(dir,'1.2.0','assets'))).not.toContain('old.txt');
  expect(await readFile(join(dir,'2.0.0','assets','item.txt'),'utf8')).toBe('green');
  const file=await library.export('demo');
  try{
    const stage=await createFiles(root).prepare({format:'zip',bytes:await readFile(file.path)});
    try{expect(stage.card.data.publication.release).toMatchObject({version:'1.2.0',notes:'black'});}
    finally{await stage.dispose();}
  }finally{await file.dispose();}
  const replacement=card();
  replacement.data.publication.release.version='1.2.0';
  const {token}=await conflict(library.import(json(replacement)));
  await library.import(json(replacement),{token,action:'replace',targetId:'demo'});
  expect(await readdir(join(dir,'1.2.0'))).toEqual(['world.json']);
  await expect(library.asset('demo','assets/item.txt')).rejects.toThrow();
  await library.remove('demo',{expectedSessionCount:0});
  expect(await readdir(join(root,'worlds'))).toEqual([]);
});

it('never falls back to a higher version or accepts a linked installation or version directory',async()=>{
  const {root,library}=await world();
  const dir=join(root,'worlds','demo');
  await library.import(json(card()));
  await rename(join(dir,'1.0.0'),join(dir,'2.0.0'));
  await expect(library.export('demo')).rejects.toThrow();
  await symlink('2.0.0',join(dir,'1.0.0'));
  await expect(library.export('demo')).rejects.toThrow('INVALID_WORLD_DIRECTORY');
  const {token}=await conflict(library.import(json(card())));
  await expect(library.import(json(card()),{token,action:'replace',targetId:'demo'})).rejects.toThrow('INVALID_WORLD_DIRECTORY');
  await rename(dir,join(root,'other'));
  await symlink(join(root,'other'),dir);
  await expect(library.export('demo')).rejects.toThrow('INVALID_WORLD_DIRECTORY');
});

it('restores a redundant target version on failed downgrade and leaves no traces after failed inserts',async()=>{
  const {root,library,store}=await world();
  const first=await bundle('1.0.0','blue');
  await library.import(first);
  async function replace(version:string){
    const input=await bundle(version,'red');
    const {token}=await conflict(library.import(input));
    return library.import(input,{action:'replace',targetId:'demo',token});
  }
  await replace('2.0.0');
  store.worlds.replace=()=>{throw Error('WRITE_FAILED');};
  for(const version of ['1.0.0','3.0.0'])await expect(replace(version)).rejects.toThrow('WRITE_FAILED');
  const dir=join(root,'worlds','demo');
  expect((await readdir(dir)).sort()).toEqual(['1.0.0','2.0.0']);
  expect(await readFile(join(dir,'1.0.0','assets','item.txt'),'utf8')).toBe('blue');
  expect(library.versions.get('demo').currentVersion).toBe('2.0.0');
  store.worlds.insert=()=>{throw Error('WRITE_FAILED');};
  await expect(library.import(json(card('other')))).rejects.toThrow('WRITE_FAILED');
  expect(await readdir(join(root,'worlds'))).toEqual(['demo']);
});

it('does not serve or rewrite an obsolete package layout',async()=>{
  const {root,library}=await world();
  await library.import(await bundle('1.0.0','old'));
  const dir=join(root,'worlds','demo');
  await rename(join(dir,'1.0.0'),join(dir,'package'));
  await library.initializeFiles();
  await expect(library.asset('demo','assets/item.txt')).rejects.toThrow();
  await expect(library.export('demo')).rejects.toThrow();
  expect(await readdir(dir)).toEqual(['package']);
  expect(await readFile(join(dir,'package','assets/item.txt'),'utf8')).toBe('old');
});

it.each(['before-publish','before-commit','committed','deleting','deleted'])('recovers %s after an interrupted switch',async phase=>{
  const {root,library,store}=await world();
  await library.import(json(card()));
  const before=store.worlds.installed('demo'),dir=join(root,'worlds','demo');
  const work=join(root,'.world-work-abcdef');
  await mkdir(work);
  const deleting=phase.startsWith('delet');
  await writeFile(join(work,'switch.json'),JSON.stringify({kind:deleting?'delete':'install',before,id:'demo',version:'1.0.0',hadTarget:true}));
  await rename(deleting?dir:join(dir,'1.0.0'),join(work,'old'));
  if(phase==='deleted')store.worlds.remove('demo');
  if(!deleting){
    const next=card('demo','new');
    const dest=phase==='before-publish'?join(work,'next'):join(dir,'1.0.0');
    await mkdir(dest);
    await writeFile(join(dest,'world.json'),json(next).bytes);
    if(phase==='committed')store.worlds.replace(store.worlds.get('demo'),parseCard(next));
  }
  await library.initializeFiles();
  await library.initializeFiles();
  expect(await readdir(root)).not.toContain('.world-work-abcdef');
  if(phase==='deleted')expect(await readdir(join(root,'worlds'))).toEqual([]);
  else expect(JSON.parse(await readFile(join(dir,'1.0.0','world.json'),'utf8')).data.name).toBe(phase==='committed'?'new':'demo');
});

it('discards stale exports when their revision changes while reading',async()=>{
  const {root,library}=await world();
  await library.import(await bundle('1.0.0','red'));
  const pending=library.export('demo');
  library.patch('demo',{expectedRevision:1,name:'new'});
  await expect(pending).rejects.toThrow('WORLD_REVISION_CONFLICT');
  expect((await readdir(root)).filter(name=>name.startsWith('.world-work-'))).toEqual([]);
});

it('restores all versions and sessions if deletion fails after the directory moves',async()=>{
  const {library,saves,store,root}=await world();
  await library.import(json(card()));
  const {sessionId}=saves.create(choice);
  const next=await bundle('2.0.0','blue');
  const {token}=await conflict(library.import(next));
  await library.import(next,{action:'replace',targetId:'demo',token});
  store.worlds.remove=()=>{throw Error('DELETE_FAILED');};
  await expect(library.remove('demo',{deleteSessions:true,expectedSessionCount:1})).rejects.toThrow('DELETE_FAILED');
  expect(saves.get(sessionId).worldId).toBe('demo');
  expect((await readdir(join(root,'worlds','demo'))).sort()).toEqual(['1.0.0','2.0.0']);
});
