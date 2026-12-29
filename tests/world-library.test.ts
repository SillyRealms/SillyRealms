import {paperWorld} from './fixtures/content.js';
import {expect,it} from 'vitest';
import {createHash} from 'node:crypto';
import {join} from 'node:path';
import {mkdir,readFile,writeFile,readdir,symlink} from 'node:fs/promises';
import {Readable} from 'node:stream';
import {createFiles,parseCard} from '@sillyrealms/server/testing';
import {card,runCard,choice,conflict,global,world,json} from './fixtures/world.js';

it('checks author references, state selectors, templates and forbidden fields',()=>{
  const c=card();
  for(const delta of [{openings:[]},{characters:[...c.data.characters,...c.data.characters]},{state:{unknown:[]}},
    {agents:[]},{extensions:{defaultAgentId:'x'}},{ui:{stage_main:'Missing'}},
    {lorebook:[{id:'me',prompt:'x'}]},{lorebook:[{id:'x',prompt:'<% if ( %>'}]},
    {openings:[{...c.data.openings[0],userCharacterIds:['no']}]},{openings:[{...c.data.openings[0],state:{}}]}]){
    expect(()=>parseCard({...c,data:{...c.data,...delta}})).toThrow();
  }
});
it('requires the shared slot shape and rejects legacy world UI fields',()=>{
  const c=card();
  const slot={id:'root',slot:'header',name:'Root',component:'Root'};
  const components=[{id:'Root',path:'sr-asset://components/Root.tsx'}];
  const parse=(ui:object)=>parseCard({...c,data:{...c.data,ui:{components,...ui}}});
  expect(()=>parse({slots:[slot]})).not.toThrow();
  expect(()=>parse({stage_slots:[slot]})).toThrow();
  expect(()=>parse({slots:[{...slot,description:'Root'}]})).toThrow();
  expect(()=>parse({slots:[{...slot,component:'Missing'}]})).toThrow();
});
it('stages author folders, exports their installed content, validates declared dependencies and rejects linked assets',async()=>{
  const {root,library,read}=await world();
  const directory=join(root,'author');
  await mkdir(join(directory,'components'),{recursive:true});
  const c=card();
  const components=['Root','Child'].map(id=>({id,path:'sr-asset://components/'+id+'.tsx'}));
  Object.assign(c.data,{ui:{components,slots:[{id:'root',slot:'header',name:'Root',component:'Root'}]}});
  const missing='sr-asset://assets/missing.png';
  Object.assign(c.data,{resources:[{type:'art',items:[{id:'m',prompt:'missing',asset:missing}]}]});
  const manifest=join(directory,'world.json');
  await writeFile(manifest,json(c).bytes);
  const file=join(directory,'components','Root.tsx');
  await writeFile(file,"import Missing from './Missing';export default Missing;");
  await writeFile(join(directory,'components','Child.tsx'),'export default ()=>null;');
  await expect(library.author(directory)).rejects.toThrow();
  await writeFile(file,"import {useSRAssetUrl} from '@sillyrealms/sdk';export default ()=>useSRAssetUrl(null);");
  await expect(library.author(directory)).rejects.toThrow('useSRAssetUrl');
  await writeFile(file,"import Child from './Child';export default Child;");
  await writeFile(manifest,json({...c,data:{...c.data,cover:missing}}).bytes);
  await expect(library.author(directory)).rejects.toThrow('$.data.cover');
  await writeFile(manifest,json(c).bytes);
  await library.author(directory);
  expect(Object.keys((await read.components('demo',['Root']))[0]!.files)).toHaveLength(2);
  await expect(library.asset('demo','../world.json')).rejects.toThrow();
  await symlink(file,join(directory,'components','Linked.tsx'));
  await expect(library.author(directory)).rejects.toThrow();
  await expect(library.import(json(c))).rejects.toThrow();
  expect((await readdir(root)).filter(n=>n.startsWith('.world-'))).toEqual([]);
});
it('manages tags, literal search, conflict freshness, clean copy export and confirmed removal',async()=>{
  const {root,library,saves,sessions,state,read}=await world();
  const src=json(card('demo','100%_'));
  await library.import(src);
  await library.builtin(src,{id:'demo',name:'100%_'});
  await library.import(json(card('unrelated')));
  const {sessionId}=saves.create(choice);
  state.update(sessionId,{target:global,updates:[{path:'night',value:true}]});
  expect(library.page({q:'%_',tags:['B','A']}).items.map(w=>w.sessionCount)).toEqual([1]);
  const first=library.page({limit:1});
  expect(library.page({limit:1,cursor:first.nextCursor!}).items[0]?.id).not.toBe(first.items[0]?.id);
  const {token}=await conflict(library.import(src));
  library.patch('demo',{expectedRevision:1,name:'Modified',tags:['A','C'],coverMosaicEnabled:true});
  expect(()=>library.patch('demo',{name:'Old',expectedRevision:1})).toThrow('WORLD_CONFLICT');
  expect(library.details('demo').extensions?.custom).toBe(1);
  expect(await readFile(join(root,'worlds','demo','1.0.0','world.json'))).toEqual(src.bytes);
  const renewed=await conflict(library.import(src,{action:'copy',token}));
  expect(renewed.token).not.toBe(token);
  const copy=await library.import(src,{action:'copy',token:renewed.token});
  expect(copy.updateSourceId).toBe('demo');
  const second=saves.create({...choice,worldId:copy.id});
  expect(read.display(second.sessionId)).toMatchObject({worldId:copy.id,id:'demo',specVersion:'1.0'});
  expect(state.query(second.sessionId,{target:global})[0]?.value).toBe(false);
  const files=createFiles(root);
  for(const id of [copy.id,'demo']){
    const output=await library.export(id);
    const parsed=await files.prepare({format:'zip',bytes:await readFile(output.path)});
    const data=parsed.card.data;
    expect(data.state?.global?.[0]?.value).toBe(false);
    expect(data.id).toBe(id);
    if(id===copy.id)expect(data.publication.updateUrl).toBeUndefined();
    else expect(data).toMatchObject({name:'100%_',tags:['A','B']});
    await parsed.dispose();
    await output.dispose();
  }
  library.tags.move(['C','A','B']);
  library.tags.rename('C','D');
  library.tags.remove('B');
  expect(library.tags.list().map(t=>t.name)).toEqual(['D','A']);
  await expect(library.remove('demo',{expectedSessionCount:1})).rejects.toThrow();
  await expect(library.remove('demo',{expectedSessionCount:1,deleteSessions:true},new Set())).rejects.toThrow();
  await library.remove('demo',{expectedSessionCount:1,deleteSessions:true});
  expect(()=>sessions.get(sessionId)).toThrow();
  expect(sessions.get(second.sessionId)).toBeTruthy();
});
it('rejects narrowed bounds and lost roles, rejects missing or restricted openings and restores files on commit failure',async()=>{
  const {root,library,saves,read,store}=await world();
  const source=json(card());
  await library.import(source);
  const {sessionId}=saves.create(choice);
  const install=async(c:ReturnType<typeof card>)=>{
    const uploaded=json(c);
    const {token}=await conflict(library.import(uploaded));
    return library.import(uploaded,{token,targetId:'demo',action:'replace'});
  };
  const next=card('new','demo');
  next.data.state.session[0]!.max=9;
  await expect(install(next)).rejects.toThrow('WORLD_UPDATE_INCOMPATIBLE');
  next.data.state.session[0]!.max=11;
  next.data.openings[0]!.id='new';
  await expect(install(next)).rejects.toThrow('WORLD_UPDATE_INCOMPATIBLE');
  next.data.openings[0]!.id='first';
  next.data.openings[0]!.userCharacterIds=['other'];
  await expect(install(next)).rejects.toThrow('WORLD_UPDATE_INCOMPATIBLE');
  next.data.characters[0]!.userSelectable=false;
  await expect(install(next)).rejects.toThrow('WORLD_UPDATE_INCOMPATIBLE');
  next.data.characters[0]!.userSelectable=true;
  next.data.openings[0]!.userCharacterIds=['me'];
  const replace=store.worlds.replace;
  store.worlds.replace=(...args)=>{replace(...args);throw Error('WRITE_FAILED');};
  await expect(install(next)).rejects.toThrow('WRITE_FAILED');
  expect(await readFile(join(root,'worlds','demo','1.0.0','world.json'))).toEqual(source.bytes);
  store.worlds.replace=replace;
  expect((await install(next)).id).toBe('demo');
  expect(read.binding(sessionId)?.openingId).toBe('first');
  expect(await readdir(join(root,'worlds'))).toEqual(['demo']);
});
it('validates downloaded hashes and origin, cancellation and failure without automatic retries',async()=>{
  const next=card();
  next.data.publication.release.version='1.1.0';
  const payload=json(next).bytes;
  let body=payload;
  const hash=createHash('sha256').update(body).digest('hex');
  const index={schemaVersion:2,id:'demo',versions:[{...next.data.publication.release,specVersion:'1.0',
    artifact:{sha256:hash,sizeBytes:body.length,url:'https://example.org/card',format:'json'}}]};
  let requests=0;
  const {root,library}=await world(async url=>{
    requests++;
    return Readable.from([url.endsWith('versions')?json(index).bytes:body]);
  });
  await library.import(json(card()));
  const {versions}=library;
  expect((await versions.refresh('demo')).latestVersion).toBe('1.1.0');
  const apply=()=>versions.apply('demo',{version:'1.1.0',expectedRevision:1,expectedSha256:hash});
  index.versions[0]!.specVersion='0.8';
  expect((await versions.refresh('demo')).versions[0]?.supported).toBe(false);
  await expect(apply()).rejects.toThrow('WORLD_UPDATE_CONFLICT');
  expect(requests).toBe(2);
  index.versions[0]!.specVersion='1.0';
  expect((await versions.refresh('demo')).versions[0]?.supported).toBe(true);
  body=Buffer.concat([payload,Buffer.from(' ')]);
  await expect(apply()).rejects.toThrow('WORLD_ARTIFACT_INVALID');
  expect(requests).toBe(4);
  body=payload;
  expect((await apply()).revision).toBe(2);
  await expect(apply()).rejects.toThrow();
  index.id='other';
  await expect(versions.refresh('demo')).rejects.toThrow('WORLD_UPDATE_SOURCE_CHANGED');
  expect(versions.get('demo')).toMatchObject({updateStatus:'failed',latestVersion:'1.1.0'});
  await expect(versions.refresh('demo',AbortSignal.abort())).rejects.toThrow();
  await expect(library.import({format:'zip',bytes:body})).rejects.toThrow();
  const controller=new AbortController();
  const stream=Readable.from((async function*(){yield body;controller.abort();})());
  await expect(library.import({format:'json',bytes:stream},undefined,controller.signal)).rejects.toThrow();
  expect((await readdir(root)).filter(n=>n.startsWith('.world-'))).toEqual([]);
});

it('accepts 1.0 run fields and checks each scope independently',async()=>{
  const c=runCard();
  expect(parseCard(c).data.state?.run).toEqual(c.data.state.run);
  const {library}=await world();
  await expect(library.import(json({...c,specVersion:'0.8'}))).rejects.toThrow();
  const money=c.data.state.run[1]!;
  for(const scope of ['global','session','run']){
    const check=(fields:unknown[])=>parseCard({...c,data:{...c.data,state:{...c.data.state,[scope]:fields}}});
    expect(()=>check([money])).not.toThrow();
    expect(()=>check([money,money])).toThrow();
    for(const change of [{type:'date'},{value:'1'},{max:1},{min:12000},{rules:{'other':'bad'}},
      {rules:{'money[0]':'bad'}},{description:'{{user}}'},{rules:{money:'{{ user }}'}}])
      expect(()=>check([{...money,...change}])).toThrow();
  }
});
it('permits run definitions before saves and only compatible replacements afterwards',async()=>{
  const {saves,library,store}=await world();
  await library.import(json(card()));
  const install=async(c:ReturnType<typeof runCard>|ReturnType<typeof card>)=>{
    const file=json(c),{token}=await conflict(library.import(file));
    return library.import(file,{action:'replace',targetId:'demo',token});
  };
  await install(runCard());
  expect(()=>saves.create(choice)).toThrow('WORLD_CONFLICT');
  saves.create({...choice,expectedRevision:2});
  await expect(install(card())).rejects.toThrow('WORLD_UPDATE_INCOMPATIBLE');
  for(const change of [{id:'gold',rules:{gold:'new'}},{type:'json',min:undefined,max:undefined},{min:1},{max:9000}]){
    const c=runCard();Object.assign(c.data.state.run[1]!,change);
    await expect(install(c)).rejects.toThrow('WORLD_UPDATE_INCOMPATIBLE');
  }
  const c=runCard();
  Object.assign(c.data.state.run[1]!,{description:'New',rules:{money:'new'},min:-1});
  await install(c);
  expect(store.worlds.content('demo').data.state?.run?.[1]?.description).toBe('New');
});

it('preserves the installed definition and author keys during export',async()=>{
  const {library,root,read,saves,store}=await world();
  const item={id:'portrait',asset:'sr-asset://assets/missing.mp4',prompt:'Portrait',
    characterIds:['user_id','user_id','unbound'],metadata:{'demo/art':{pose_name:'standing',offset:[0,null,false]}}};
  const resources=[{type:'sprite',items:[item,item]},{type:'sprite',items:[item]},
    {type:'music',items:[{...item,asset:'sr-asset://assets/a.png'}]},
    {type:'custom',items:[{...item,asset:'sr-asset://assets/data.unknown'}]}];
  const paper=paperWorld();
  const input={...paper,data:{...paper.data,resources}},source=json(input);
  const {id}=await library.import(source);
  const {sessionId}=saves.create({worldId:id,expectedRevision:1,openingId:'at_home',userCharacterId:'user_id'});
  expect(read.display(sessionId)?.resources).toStrictEqual(resources);
  const definition=store.worlds.definition(id);
  expect(Object.isFrozen(definition.resources[0]?.items[0]?.metadata)).toBe(true);
  expect(store.worlds.definition(id)).toBe(definition);
  expect(definition.resources).toStrictEqual(resources);
  expect(library.details(id).resources).toStrictEqual(resources);
  expect(library.details(id)).toMatchObject({
    publication:{creatorNotes:'author_notes',release:{publishedAt:'2026-01-01T00:00:00Z'}},
    characters:[{id:'user_id',userSelectable:true,load:{mode:'onMention',keywordLogic:'all',excludeKeywords:['no']}}],
    openings:[{userCharacterIds:['user_id']}],lorebook:[{load:{mode:'onDemand'}}],
    extensions:{coverMosaicEnabled:false,custom:{cover_mosaic_enabled:'keep'}},ui:{messageRules:[]},
    state:{global:[{id:'hp_max',value:{user_selectable:42}}]},
  });
  expect(await readFile(join(root,'worlds',id,'1.0.0','world.json'))).toEqual(source.bytes);
  const exported=await library.export(id);
  try{
    const stage=await createFiles(root).prepare({format:'zip',bytes:await readFile(exported.path)});
    try{
      expect(stage.card.specVersion).toBe('1.0');
      expect(stage.card.data.resources).toStrictEqual(resources);
      expect(stage.card).toEqual(parseCard(input));
    }finally{await stage.dispose();}
  }finally{await exported.dispose();}
});

it('rejects old directories and disables unsupported cards without losing the last good index',async()=>{
  const input=paperWorld(),bytes=json(input).bytes;
  const sha256=createHash('sha256').update(bytes).digest('hex');
  const release={...input.data.publication.release,specVersion:'0.9',
    artifact:{sha256,sizeBytes:bytes.length,url:'https://example.org/file',format:'json'}};
  let index:unknown={schemaVersion:2,id:'paper',versions:[release]};
  const {library}=await world(async()=>Readable.from([json(index).bytes]));
  await library.import(json(input));
  const {versions}=await library.versions.refresh('paper');
  expect(versions[0]).toMatchObject({supported:false,specVersion:'0.9'});
  await expect(library.versions.apply('paper',{version:'1.0.0',expectedRevision:1,expectedSha256:sha256}))
    .rejects.toThrow('WORLD_UPDATE_CONFLICT');
  index={schema_version:1,id:'paper',versions:[]};
  await expect(library.versions.refresh('paper')).rejects.toThrow();
  index={schemaVersion:1,id:'paper',versions:[]};
  await expect(library.versions.refresh('paper')).rejects.toThrow('WORLD_INDEX_SCHEMA_UNSUPPORTED');
  expect(library.versions.get('paper').versions).toEqual(versions);
});
