import {it,expect,expectTypeOf} from 'vitest';
import {hookNames,executionHookNames,type HookName,type PluginManifest} from '@sillyrealms/contracts/plugin';
import type {HookInputs} from '@sillyrealms/contracts/hooks';
import {pluginManifestSchema,pluginManifestJsonSchema,pluginSpec} from '@sillyrealms/contracts/plugin-manifest';
import {parseManifest,compareVersion} from './manifest.js';
const base={id:'test/static',name:'Demo',specVersion:pluginSpec,version:'1.0.0'};
const parts={id:'shared',name:{default:'Bag',translations:{ja:'バッグ'}}};
const slot={...parts,component:'Bag',slot:'sidebar.right'};
const rule={...parts,description:'Inventory',roles:['assistant'],pattern:'hi',replacement:{type:'html',text:'Hello'}};
const ui={components:[{id:'Bag',path:'components/Bag.tsx'}],slots:[slot],messageRules:[rule]};
it('accepts static, text-only and mixed declarations and rejects the entire invalid manifest',()=>{
  expect(parseManifest({...base,ui}).ui).toEqual(ui);
  const described={...ui,slots:[{...slot,description:'Inventory'}]};
  expect(()=>parseManifest({...base,ui:described})).toThrow(expect.objectContaining({packageField:'test/static.manifest.json.ui.slots.0.description'}));
  expect(parseManifest({...base,ui:{messageRules:[rule]}}).runtime).toBeUndefined();
  for(const invalid of [{}, {stage:'Bag'}, {composer:[]},{viewData:{}},{components:ui.components},
    {slots:[slot,slot]},{messageRules:[rule,rule]},
    ...[{component:'Other'},{meta:{}},{name:'  '},{id:' x'},{slot:'world.sidebar'},{icon:'i'},
      {description:{default:'Demo',translations:{ja:'例'}}}].map(x=>({slots:[{...slot,...x}]})),
    ...[{pattern:'['},{flags:'gg'},{flags:'y'},{roles:[]},{roles:['user','user']},
      {replacement:{type:'component',component:'Other'}}].map(x=>({messageRules:[rule,{...rule,id:'b',...x}]}))])
    expect(()=>parseManifest({...base,ui:'slots' in invalid||'messageRules' in invalid?{...ui,...invalid}:invalid})).toThrow();
});

it('uses one Hook vocabulary for manifest types, diagnostics, the host and editor',()=>{
  const parse=(...hooks:string[])=>parseManifest({...base,runtime:{entry:'quickjs',path:'runtime/main.js',hooks}});
  expectTypeOf<keyof HookInputs>().toEqualTypeOf<HookName>();
  expect(hookNames).toHaveLength(9);
  expect(executionHookNames.run).toEqual(hookNames.filter(h=>h!=='runDeleted'));
  expectTypeOf<typeof hookNames[number]>().toEqualTypeOf<HookName>();
  expectTypeOf<NonNullable<NonNullable<PluginManifest['runtime']>['hooks']>[number]>().toEqualTypeOf<HookName>();
  expect(parse(...hookNames).runtime?.hooks).toEqual(hookNames);
  for(const key of ['UserPromptSubmit','RunAccepted','MessageCommitted','PreCompact','PostCompact',
    'PreModelRequest','PostModelRequest','PreToolUse','PostToolUse','Interrupt','Stop','run.completed','run.deleted',
    'run/completed','RunCompleted','runCompleted\n','RunDeleted','userPromptSubmitted','runInterruptRequested',
    'runSettled','runCompleted','beforeToolUse','afterToolUse']){
    expect(()=>parse(key)).toThrow(expect.objectContaining({packageField:'test/static.manifest.json.runtime.hooks.0'}));
  }
  for(const key of hookNames)expect(()=>parse(key,key)).toThrow();
  expect(pluginManifestJsonSchema()).toMatchObject({
    additionalProperties:false,properties:{
      specVersion:{const:pluginSpec},runtime:{additionalProperties:false,properties:{
        hooks:{items:{enum:hookNames},minItems:1,uniqueItems:true},tools:{items:{additionalProperties:false}},
        dynamicContext:{const:true},variables:{minItems:1,uniqueItems:true},
      }},
      ui:{additionalProperties:false,properties:{
        slots:{items:{properties:{slot:{enum:expect.arrayContaining(['sidebar.right'])}}}},
        messageRules:{items:{properties:{replacement:{oneOf:expect.any(Array)}}}},
        components:{items:{required:['id','path']}},
      }},
    },
  });
});

it('shares static validation and keeps filesystem constraints and compatibility on the host',()=>{
  expect(pluginManifestSchema.parse({...base,ui})).toEqual(parseManifest({...base,ui}));
  const runtime={entry:'quickjs',path:'runtime/main.js',hooks:['agentFinished']};
  for(const fields of [
    {runtime:{...runtime,hooks:['run.completed']}},{runtime:{...runtime,path:'runtime/../../evil.js'}},
    {ui:{...ui,slots:[{...slot,component:'Missing'}]}},{ui:{messageRules:[{...rule,pattern:'['}]}},
    {runtime:{...runtime,tools:[{name:'constructor',title:'x',description:'x'}]}},
    {extra:'unsupported'},{locales:{fr:'fr.json'}},
  ]){
    const input={...base,...fields};
    expect(pluginManifestSchema.safeParse(input).success).toBe(false);
    expect(()=>parseManifest(input)).toThrow('INVALID_REQUEST');
  }
  for(const path of ['runtime/com1.js','runtime/'+('界'.repeat(90))+'.js']){
    expect(()=>parseManifest({...base,runtime:{...runtime,path}})).toThrow(expect.objectContaining({
      packageField:'test/static.manifest.json.runtime.path',
    }));
  }
  const future={...base,minHostVersion:'9.0.0'};
  expect(pluginManifestSchema.parse(future)).toEqual(future);
  expect(()=>parseManifest(future)).toThrow('HOST_VERSION_UNSUPPORTED');
});

it('rejects old package versions before reporting obsolete declaration fields',()=>{
  const previous={...base,specVersion:'0.2',runtime:{entry:'quickjs',path:'runtime/main.js',hooks:['run.completed']}};
  expect(pluginManifestSchema.safeParse(previous).success).toBe(false);
  expect(()=>parseManifest(previous)).toThrow(expect.objectContaining({
    message:'PLUGIN_SPEC_UNSUPPORTED',packageField:'test/static.manifest.json.specVersion',
  }));
});

it('enforces the protocol type, SemVer identifiers, host boundaries and precedence without rounding',()=>{
  const valid={...base,pages:{settings:'components/Settings.tsx'}};
  for(const specVersion of [8,'8',0.2,'0.1',null])expect(()=>parseManifest({...valid,specVersion})).toThrow();
  for(const value of ['v1.2.0','1.0','01.0.0','1.0.0-01','1.0.0-alpha.01+build','1.0.0+.','1.0.0-x..y','1.0.0-β']){
    expect(()=>parseManifest({...valid,version:value})).toThrow();
    expect(()=>parseManifest({...valid,minHostVersion:value})).toThrow();
  }
  for(const minHostVersion of ['0.1.0','0.1.0-rc.1','0.1.0+build.1'])
    expect(parseManifest({...valid,minHostVersion}).minHostVersion).toBe(minHostVersion);
  expect(()=>parseManifest({...valid,minHostVersion:'0.1.1-beta'})).toThrow('HOST_VERSION_UNSUPPORTED');
  const versions=['1.0.0-alpha','1.0.0-alpha.1','1.0.0-alpha.beta','1.0.0-beta.2','1.0.0-beta.11',
    '1.0.0-rc.1','1.0.0','1.9.0','1.10.0','9007199254740992.0.0','9007199254740993.0.0'];
  for(const [i,v] of versions.entries()){
    expect(parseManifest({...valid,version:v}).version).toBe(v);
    if(i)expect(compareVersion(v,versions[i-1]!)).toBeGreaterThan(0);
  }
  expect(compareVersion('1.0.0+build.01','1.0.0+2')).toBe(0);
});

it('requires nonempty independent runtime capabilities and validates every package agent',()=>{
  const entry={entry:'quickjs',path:'runtime/main.js'};
  const agent={id:'story',path:'agents/story.json'};
  const runtime={...entry,variables:['day'],dynamicContext:true};
  expect(parseManifest({...base,runtime,agents:[agent]}).runtime).toEqual(runtime);
  for(const invalid of [{},{provider:{variables:['day']}},{context:true},{variables:[]},{dynamicContext:false},
    {tools:[]},{hooks:[]},{variables:['day','day']},{variables:['constructor']}])
    expect(()=>parseManifest({...base,runtime:{...entry,...invalid}})).toThrow();
  for(const invalid of [{agent},{agent,agents:[agent]},{agents:[]},{agents:[agent,agent]},
    ...[{visibility:'public'},{id:'x#story'},{install:1},{path:'../a.json'},{path:'agents/../../a.json'}].map(x=>({agents:[{...agent,...x}]}))])
    expect(()=>parseManifest({...base,runtime,...invalid})).toThrow();
});

it('accepts four page combinations and requires a home page for default pinning',()=>{
  const home='components/pages/Home.tsx',settings='components/Setting.tsx';
  expect(parseManifest({...base,ui,pinned:false}).pages).toBeUndefined();
  expect(parseManifest({...base,pages:{settings}}).pages).toEqual({settings});
  expect(parseManifest({...base,pages:{settings},pinned:false}).pinned).toBe(false);
  expect(()=>parseManifest({...base,pages:{settings},pinned:true})).toThrow(
    expect.objectContaining({packageField:'test/static.manifest.json.pinned'}));
  for(const pages of [{home},{home,settings}]){
    expect(parseManifest({...base,pages,pinned:true})).toMatchObject({pages,pinned:true});
  }
  for(const fields of [{specVersion:'0.3',settings},{settings},{pages:{}},{pages:{extra:home}},{pages:{home:[home]}},
    {pinned:true},{pinned:'false',pages:{home}},...['pages/Home.tsx','components/../Home.tsx','components//Home.tsx',
      'components/Home.html','components/Home.jsx','components/Home.tsx?x'].map(home=>({pages:{home}}))]){
    expect(()=>parseManifest({...base,ui,...fields})).toThrow();
  }
  expect(pluginManifestJsonSchema()).toMatchObject({
    properties:{pages:{additionalProperties:false,minProperties:1},pinned:{type:'boolean'}},
    if:{required:['pinned'],properties:{pinned:{const:true}}},
    then:{required:['pages'],properties:{pages:{required:['home']}}},
  });
});
