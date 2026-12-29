import {expect,it} from 'vitest';
import {environment,stage} from './fixtures/session-sources.js';
import {service} from './fixtures/server.js';
import {installZip,pack,manifest} from './fixtures/plugins/index.js';
import {author} from './fixtures/extensions/index.js';

const ref={providerType:'plugin' as const,providerId:'demo/ui'};
const target={...ref,id:'button'};
it('reads empty UI preferences without a write and rejects malformed stored choices',async()=>{
  const {db,sessions,open,runtime,source,events}=await environment();
  const before=sessions.get('s');
  const update=(raw:unknown)=>db.prepare("UPDATE sessions SET runtime_config=? WHERE id='s'").run(JSON.stringify(raw));
  for(const ui of [undefined,{}, {slots:[],messageRules:null}])expect(()=>update({...before.runtimeConfig,ui})).toThrow();
  const row={...target,enabled:false};
  for(const slots of [[row,row],[{...row,id:' '}],[{...row,name:'extra'}],[{...row,enabled:true}],[{...row,providerId:' p'}]]){
    update({...before.runtimeConfig,ui:{slots,messageRules:[],messageRuleOrder:[]}});
    // The directory has no dependency on model choices or UI preferences.
    expect(await open().directory()).toEqual({ui:[],uiErrors:[]});
    expect(()=>open().describe()).toThrow('INVALID_SESSION_CONFIG');
    await expect(runtime.patch('s',{fontSize:15})).rejects.toThrow('INVALID_SESSION_CONFIG');
  }
  update(before.runtimeConfig);
  runtime.register(ref.providerId,{source:source(ref.providerId,[])});
  const writes=()=>db.prepare('SELECT total_changes() AS n').get()!.n;
  const n=writes();
  await open().directory();open().describe();
  await runtime.patch('s',{ui:{op:'slot.enabled',target,enabled:true}});
  expect(writes()).toBe(n);
  expect(events).toEqual([]);
  expect(sessions.get('s')).toEqual(before);
});
it('persists only actual preference changes without altering activity or Agent targets',async()=>{
  const {db,sessions,open,runtime,events}=await environment();
  const before=sessions.get('s'),agent=open().target.runtimeConfig;
  const writes=()=>db.prepare('SELECT total_changes() AS n').get()!.n;
  const initial=Number(writes());
  for(const key of ['observationEnabled','storyAfterExpanded','storyRunAsideExpanded'] as const){
    expect(open().describe()).not.toHaveProperty(key);
    expect(agent).not.toHaveProperty(key);
    const value=before.runtimeConfig[key];
    for(const next of [value,!value,!value])await runtime.patch('s',JSON.parse(JSON.stringify({[key]:next})));
    expect(open().describe().runtimeConfig[key]).toBe(!value);
  }
  expect(writes()).toBe(initial+3);
  expect(events).toHaveLength(3);
  expect(open().target.runtimeConfig).toEqual(agent);
  expect(sessions.get('s').updatedAt).toBe(before.updatedAt);
});
it('keeps a disabled slot when a source fails and discards cancelled replies',async()=>{
  const {runtime,source,sessions,open}=await environment();
  const data=stage(ref.providerId);
  let invalid=false;
  runtime.register(ref.providerId,{source:{...source(ref.providerId,[]),readUI:()=>({ui:{...data,slots:invalid?[...data.slots,...data.slots]:data.slots}})}});
  await runtime.patch('s',{ui:{op:'slot.enabled',target,enabled:false}});
  const saved=sessions.get('s');
  invalid=true;
  expect(await open().directory()).toEqual({ui:[],uiErrors:[{...ref,kind:'source',code:'UI_SOURCE_FAILED'}]});
  const stop=new AbortController(),pending=open().directory(stop.signal);
  stop.abort();
  await expect(pending).rejects.toThrow();
  expect(sessions.get('s')).toEqual(saved);
});
it('queries declarations independently and rejects forged declarations, identities and component credentials',async()=>{
  const {setup,request,call}=await service();
  const {session}=await setup(),path=session+'/ui';
  const rule={id:'item',name:'Rule',description:'Marks',pattern:'Hello',roles:['assistant'],replacement:{type:'markdown',text:'Hi'}};
  const target={providerType:'plugin',providerId:manifest.id,id:'demo'};
  await installZip(call,await pack());
  const pkg=(id:string)=>author(id,undefined,'',{},undefined,{messageRules:[rule]});
  const ids=['test/a','test/b','test/c'];
  for(const id of ids)await installZip(call,await pkg(id));
  const base=await call(session);
  expect(base).not.toHaveProperty('ui');
  expect(base.runtimeConfig.ui).toEqual({slots:[],messageRules:[],messageRuleOrder:[]});
  expect((await request(path+'?enter=true')).status).toBe(400);
  const view=await call(path),source=view.ui.find((item:typeof ref)=>item.providerId===manifest.id);
  const [file]=await call(session+'/ui/components','POST',{providerType:'plugin',providerId:manifest.id,version:source.version,components:source.components});
  const headers={'X-SR-Binding':file.binding.token},change={op:'slot.enabled',target,enabled:false};
  expect((await request(path,'GET',undefined,headers)).status).toBe(403);
  expect((await request(session,'PATCH',{ui:change},headers)).status).toBe(403);
  expect((await request(session,'PATCH',{observationEnabled:true},headers)).status).toBe(403);
  for(const key of ['storyAfterExpanded','storyRunAsideExpanded']){
    expect((await request(session,'PATCH',{[key]:true},headers)).status).toBe(403);
    expect((await request(session,'PATCH',{[key]:1})).status).toBe(400);
    expect((await request(session,'PATCH',{[key]:false,fontSize:15})).status).toBe(400);
  }
  expect((await request(session,'PATCH',{observationEnabled:1})).status).toBe(400);
  expect((await request(session,'PATCH',{observationEnabled:true,fontSize:15})).status).toBe(400);
  const keys=ids.map(providerId=>({providerType:'plugin',providerId,id:'item'}));
  for(const ui of [{...change,op:'messageRule.enabled'},{...change,expected:true},{...change,target:{...target,name:'x'}},
    {...change,target:keys[0]},{op:'messageRules.order',order:[keys[0],keys[1],keys[0]]},{op:'messageRules.order',order:keys.slice(1)}])
    expect([400,409]).toContain((await request(session,'PATCH',{ui})).status);
  await call(session,'PATCH',{ui:change});
  await call(session,'PATCH',{ui:{op:'messageRule.enabled',target:keys[0],enabled:false}});
  await call('/plugins/test/b/enabled','PATCH',{enabled:false});
  expect((await call(path)).ui.find((row:typeof ref)=>row.providerId==='test/b')).toBeUndefined();
  const order=[keys[2],keys[0]];
  const saved=await call(session,'PATCH',{ui:{op:'messageRules.order',order}});
  expect(saved.runtimeConfig.ui).toEqual({slots:[{...target,enabled:false}],messageRules:[{...keys[0],enabled:false}],messageRuleOrder:order});
  await call('/plugins/test/b/enabled','PATCH',{enabled:true});
  expect((await call(session)).runtimeConfig).toEqual(saved.runtimeConfig);
  const legacy=await request('/plugins/inspect','POST',await pack({...manifest,ui:{...manifest.ui,stage:'Demo'}}));
  expect(await legacy.json()).toMatchObject({success:false,errorMessage:expect.stringContaining('manifest.json.ui.stage')});
  expect((await call(path)).ui.find((row:typeof ref)=>row.providerId===manifest.id).version).toBe(source.version);
},20000);

it.each([8,128])('reads each of %i sources once per directory read without writes',async size=>{
  const {runtime,source,open,db}=await environment();
  const ids=Array.from({length:size},(_,i)=>'test/p'+i);
  const reads:string[]=[];
  let slotsRead=0;
  for(const id of ids)runtime.register(id,{source:{...source(id,[]),readUI(){
    reads.push(id);
    const data=stage(id);
    return {ui:{...data,slots:Array.from({length:4},(_,i)=>({...data.slots[0]!,get id(){slotsRead++;return 'slot'+i;}}))}};
  }}});
  const changes=()=>db.prepare('SELECT total_changes() AS n').get()!.n;
  const before=changes();
  for(let i=1;i<=2;i++){
    const view=await open().directory();
    expect(reads.splice(0)).toEqual(ids);
    expect(view.ui.flatMap(row=>row.slots)).toHaveLength(size*4);
    expect(slotsRead).toBe(i*size*4);
    expect(changes()).toBe(Number(before));
  }
});

it('validates the story slots through plugin import and keeps the same component identity',async()=>{
  const {setup,call,request}=await service();
  const {session}=await setup();
  const item={id:'panel',slot:'story.after',name:'Notes',component:'Demo'};
  const zip=(slots:object[])=>pack({...manifest,ui:{...manifest.ui,slots}});
  for(const slots of [[item,item],[{...item,active:true}],[{...item,slot:'story.run.after'}],[{...item,component:'Missing'}]]){
    const response=await request('/plugins/inspect','POST',await zip(slots));
    expect(await response.json()).toMatchObject({success:false});
  }
  const slots=[item,{...item,id:'tail'},{...item,id:'companion',slot:'story.run.aside'}];
  await installZip(call,await zip(slots));
  const view=await call(session+'/ui');
  expect(view.ui.find((item:typeof ref)=>item.providerId===manifest.id).slots).toEqual(slots);
  expect((await call(session)).runtimeConfig.ui.slots).toEqual([]);
});
