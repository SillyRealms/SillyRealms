import {expect,it} from 'vitest';
import {environment,input,stage,observer} from './fixtures/session-sources.js';
import {textConfig} from './fixtures/model-credentials.js';

const config={agentId:'missing',apiModelConfigId:null};
it('creates atomically, checks real references, batches by source and validates opaque JSON',async()=>{
  const {db,sessions,thread,calls,runtime,events}=await environment();
  const t={sessionId:'second',threadId:'main'};
  for(let i=1;i<=3;i++){
    expect(()=>sessions.transaction(()=>{
      sessions.create({id:t.sessionId,runtimeConfig:config});
      if(i>1) thread.create(t);
      if(i>2) thread.seed(t,{agentId:'story',content:'once'});
      throw Error('rollback');
    })).toThrow('rollback');
    expect(()=>sessions.get(t.sessionId)).toThrow();
  }
  expect(()=>sessions.create({id:'bad',runtimeConfig:{...config,apiModelConfigId:'unknown'}})).toThrow();
  for(const provider of [JSON.parse('{"__proto__":{}}'),{bad:{constructor:true}},{bad:{n:NaN}},{bad:{c:()=>1}}])
    expect(()=>sessions.create({id:'bad',runtimeConfig:Object.assign({},config,{provider})})).toThrow();
  sessions.create({id:t.sessionId,runtimeConfig:config});
  thread.create(t);
  expect(sessions.get(t.sessionId).runtimeConfig).not.toHaveProperty('provider');
  expect(sessions.countByAgentId('missing')).toBe(1);
  for(const [expr,index] of [["json_extract(runtime_config,'$.agentId')",'idx_sessions_agent'],['model_ref','idx_sessions_model']])
    expect(JSON.stringify(db.prepare('EXPLAIN QUERY PLAN SELECT count(*) FROM sessions WHERE '+expr+'=?').all('test'))).toContain(index);
  const rt=runtime.getSessionRuntime(t.sessionId);
  expect(await rt.describe()).toMatchObject({effectiveAgentId:null,runtimeConfig:{agentId:'missing'}});
  thread.seed(t,{agentId:'story',content:'once'});
  expect(rt.describe()).not.toHaveProperty('main');
  expect(thread.tip(t)?.runId).toBeTruthy();
  expect(calls.concat(events.map(e=>e.name))).toEqual([]);
});
it('guards individual choices without replacing unrelated fields or filling an occupied model',async()=>{
  const {sessions,runtime,open,models,id,services}=await environment();
  const other=await models.create(textConfig);
  services.requireText=()=>({thinkingLevels:['high']});
  await runtime.patch('s',{thinkingLevel:'high',expectedModelConfigId:id});
  expect((await runtime.patch('s',{apiModelConfigId:other.id,expectedModelConfigId:id})).runtimeConfig.thinkingLevel).toBeNull();
  expect((await runtime.patch('s',{onlyIfModelUnset:true})).runtimeConfig.apiModelConfigId).toBe(other.id);
  expect(sessions.usesModel(other.id)).toBe(true);
  await expect(models.remove(other.id)).rejects.toThrow('MODEL_IN_USE');

  await runtime.patch('s',{agentId:'other',expectedAgentId:'story'});
  await runtime.patch('s',{title:'label'});
  await runtime.patch('s',{fontSize:17});
  expect(open().describe().runtimeConfig).toMatchObject({agentId:'other',fontSize:17});
  expect(sessions.get('s').title).toBe('label');
  await expect(runtime.patch('s',{agentId:'story',expectedAgentId:'story'})).rejects.toThrow('CONFIG_CONFLICT');
  await expect(runtime.patch('s',{apiModelConfigId:id,expectedModelConfigId:id})).rejects.toThrow('CONFIG_CONFLICT');
  await expect(runtime.patch('s',JSON.parse('{"provider":{}}'))).rejects.toThrow();
});
it('reads a stable directory and isolates invalid declarations without inference bindings',async()=>{
  const {runtime,source,open,calls,sessions}=await environment();
  const register=(id:string,name:string)=>runtime.register(id,{source:{...source(id,[]),
    readUI:()=>({ui:stage(name,'plugin',id)}),resourceVersion:()=> '1',
    async components(_,items){return items.map(c=>({...c,files:{[c.path]:'source'}}));}}});
  register('test/zz','Zoo');register('test/b','Alpha');const revoke=register('test/a','Alpha');
  runtime.register('test/bad',{source:{...source('test/bad',[]),readUI:()=>({ui:{...stage('test/bad'),components:[]}})}});
  expect(open().describe()).not.toHaveProperty('ui');
  const view=await open().directory();
  expect(view.ui.map(row=>row.providerId)).toEqual(['test/zz','test/b','test/a']);
  expect(view.uiErrors.map(e=>e.providerId)).toEqual(['test/bad']);
  expect(await open().components(view.ui[2]!)).toHaveLength(1);
  const target={providerType:'plugin',providerId:'test/a',id:'button'} as const;
  await runtime.patch('s',{ui:{op:'slot.enabled',target,enabled:false}});
  await revoke();
  expect((await open().directory()).ui.some(row=>row.providerId==='test/a')).toBe(false);
  expect(sessions.get('s').runtimeConfig.ui.slots).toEqual([{...target,enabled:false}]);
  expect(calls).toEqual([]);
});
it.each([[],['demo/p1'],['demo/p3','demo/p2','demo/p1']].map(plugins=>({plugins})))(
  'binds all enabled capabilities in explicit order $plugins',async({plugins})=>{
    const {add,definition,open,order,requests,target,thread}=await environment();
    add();
    definition.plugins=plugins;
    await open().execute(input);
    for(const method of ['bind','context','tools'])expect(order(method)).toEqual(plugins);
    expect(order('variables')).toEqual([]);
    expect(requests[0]?.tools).toHaveLength(plugins.length===3?5:plugins.length*2);
    expect(thread.tip(target)).toBeNull();
  });
it('skips unavailable preset plugins in both modes and reuses their declarations when restored',async()=>{
  const {open,add,services,requests,order,definition,calls}=await environment();
  const declared=['demo/p3','demo/missing','demo/p2','demo/p1'];
  definition.plugins=[...declared];
  definition.instructions=[{id:'vars',content:declared.map(id=>`<%- variables['${id}']?.name ?? '-' %>`).join(' ')}];
  await open().run(input,observer);
  expect(requests[0]!.tools).toEqual([]);
  add();
  services.pluginStatus=id=>id==='demo/p1'?'disabled':id==='demo/p2'?'failed':id==='demo/missing'?'missing':'active';
  await open().execute(input);
  for(const method of ['bind','variables','context','tools'])expect(order(method)).toEqual(['demo/p3']);
  expect(requests[1]!.tools.map(t=>t.name)).toEqual(['t4_demo_p3','t5_demo_p3']);
  calls.length=0;
  delete services.pluginStatus;
  await open().run(input,observer);
  for(const method of ['bind','variables','context','tools'])expect(order(method)).toEqual(['demo/p3','demo/p2','demo/p1']);
  expect(definition.plugins).toEqual(declared);
});
it('rejects unavailable plugins explicitly requested by complete before sending',async()=>{
  const {open,services,requests}=await environment();
  for(const [status,error] of [['missing','PLUGIN_MISSING'],['disabled','PLUGIN_DISABLED'],['failed','PLUGIN_UNAVAILABLE']] as const){
    services.pluginStatus=()=>status;
    await expect(open().complete({messages:[{role:'user',content:'hi'}],plugins:['demo/p1']})).rejects.toThrow(error);
  }
  expect(requests).toHaveLength(0);
});
it('rejects missing presets, implicit dependencies and capability overrides before admission',async()=>{
  const {open,thread,target,add,requests,definition}=await environment();
  await expect(open().run({...input,agentId:'missing'},observer)).rejects.toThrow('PRESET_MISSING');
  add();
  for(const update of [{agentId:undefined},{providers:[]},{tools:[]},{skills:[]},{plugins:[]},{useWorld:true},{options:{maxOutputTokens:1}}])
    await expect(open().run(Object.assign({},input,update),observer)).rejects.toThrow();
  definition.instructions=[{id:'bad',content:"<%- variables['demo/missing']?.name %>"}];
  await expect(open().run(input,observer)).rejects.toThrow('PLUGIN_DEPENDENCY_REQUIRED');
  expect(thread.tip(target)).toBeNull();
  expect(requests).toHaveLength(0);
});
it('omits inherited thinking for another model and preserves configured public parameters across sources',async()=>{
  const {services,runtime,sessions,thread,id,models,requests,source,definition}=await environment();
  const other=await models.create(textConfig);
  sessions.create({id:'x',runtimeConfig:{agentId:'story',apiModelConfigId:id,thinkingLevel:'high'}});
  thread.create({sessionId:'x',threadId:'main'});
  definition.plugins=['demo/p1'];
  const p=source('demo/p1',[]);
  let data:unknown;
  runtime.register('demo/p1',{source:{...p,bind(t,b){data=t!.runtimeConfig;return p.bind!(t,b);}}});
  const rt=runtime.getSessionRuntime('x');
  expect(Object.keys(rt).sort()).toEqual(['complete','components','describe','directory','execute','run','stop','target']);
  await rt.execute({...input,modelConfigId:other.id});
  expect(requests[0]?.options.thinkingLevel).toBeUndefined();
  expect(data).toEqual({agentId:'story',apiModelConfigId:id,thinkingLevel:'high'});
  expect(JSON.stringify(rt.target)).not.toContain(textConfig.apiKey);
  services.requireAvailable=()=>{throw Error('PRESET_MISSING');};
  expect((await rt.describe()).effectiveAgentId).toBeNull();
  services.requireAvailable=()=>{};
  expect((await rt.describe()).effectiveAgentId).toBe('story');
});
