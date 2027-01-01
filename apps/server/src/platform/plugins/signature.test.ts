import {expect,it} from 'vitest';
import {hookNames,pluginSpec,type PluginManifest} from '@sillyrealms/contracts/plugin';
import {inspectScript} from './signature.js';

const entry={entry:'quickjs',path:'runtime/main.js'} as const;
const id='demo/weather';
const tool={name:'forecast',title:'Weather',description:'Forecast'};
const signal=new AbortController().signal;
type Selection=Partial<NonNullable<PluginManifest['runtime']>>;
function inspect(script:string,selection:Selection){
  const manifest:PluginManifest={id,specVersion:pluginSpec,name:'Weather',version:'1.0.0',runtime:{...entry,...selection}};
  return inspectScript({manifest,script},signal);
}
function issue(exportName:string,reason:string,field:string){
  return {message:'PLUGIN_DECLARATION_MISMATCH',exportName,reason,packageField:id+'.manifest.json.runtime'+(field?'.'+field:'')};
}

it('accepts a direct entry for all hooks without running any handlers',async()=>{
  const hooks=hookNames.map(name=>name+'(){throw Error()}').join(',');
  await expect(inspect('({hooks:{'+hooks+'},tools:{forecast(){}},variables(){},dynamicContext(){}})',
    {hooks:[...hookNames],tools:[tool],variables:['a','b'],dynamicContext:true})).resolves.toBeUndefined();
});

it.each([
  ['({})',{variables:['a']},issue('variables','missing','variables')],
  ['({variables(){},dynamicContext(){}})',{variables:['a']},issue('dynamicContext','undeclared','dynamicContext')],
  ['({get variables(){throw Error()}})',{variables:['a']},issue('variables','notFunction','variables')],
  ['({dynamicContext:false})',{dynamicContext:true},issue('dynamicContext','notFunction','dynamicContext')],
  ['({tools:{forecast(){},bad(){}}})',{tools:[tool]},issue('tools.bad','undeclared','tools')],
  ['({tools:{}})',{tools:[tool]},issue('tools.forecast','missing','tools.0.name')],
  ['({tools:{forecast:null}})',{tools:[tool]},issue('tools.forecast','notFunction','tools.0.name')],
  ['({hooks:{runAccepted(){}}})',{hooks:['runAccepted','agentFinished']},issue('hooks.agentFinished','missing','hooks.1')],
  ['({hooks:{runDeleted:1}})',{hooks:['runDeleted']},issue('hooks.runDeleted','notFunction','hooks.0')],
  ['({hooks:{Stop(){}}})',{hooks:['agentStarted']},issue('hooks.Stop','undeclared','hooks')],
  ['({other(){}})',{variables:['a']},issue('other','undeclared','')],
  ['({variables(){},tools:{}})',{variables:['a']},issue('tools','undeclared','tools')],
  ['({variables(){},["__proto__"](){}})',{variables:['a']},issue('__proto__','undeclared','')],
] satisfies [string,Selection,ReturnType<typeof issue>][])('diagnoses direct exports by manifest location for %s',async(script,runtime,expected)=>{
  await expect(inspect(script,runtime)).rejects.toMatchObject(expected);
});

it.each([
  ['Missing handler hooks.agentFinished at manifest.json: runtime.hooks[1]',issue('hooks.agentFinished','missing','hooks.1')],
  ['Duplicate handler tools.forecast at manifest.json: runtime.tools[0].name',issue('tools.forecast','duplicate','tools.0.name')],
  ['Undeclared handler tools.bad at manifest.json: runtime.tools',issue('tools.bad','undeclared','tools')],
  ['Undeclared handler hooks.run.completed at manifest.json: runtime.hooks',issue('hooks.run.completed','undeclared','hooks')],
  ['Undeclared handler hooks.run.deleted at manifest.json: runtime.hooks',issue('hooks.run.deleted','undeclared','hooks')],
  ['Undeclared handler hooks.run.completed at manifest.json: runtime.tools',{message:'SCRIPT_FAILED'}],
  ['Undeclared handler hooks.run/unsafe at manifest.json: runtime.hooks',{message:'SCRIPT_FAILED'}],
  ['Expected a function for variables at manifest.json: runtime.variables',issue('variables','notFunction','variables')],
  ['Runtime setup must be synchronous and return nothing',issue('setup','invalid','path')],
  ['Missing handler hooks.agentFinished at manifest.json: runtime.hooks[0]',{message:'SCRIPT_FAILED'}],
  ['Undeclared handler tools.forecast at manifest.json: runtime.tools',{message:'SCRIPT_FAILED'}],
  ['Not a diagnostic: private token',{message:'SCRIPT_FAILED'}],
])('verifies bounded setup diagnostics against the real declaration for %s',async(message,expected)=>{
  const script='(()=>{throw Error('+JSON.stringify(message)+')})()';
  await expect(inspect(script,{hooks:['runAccepted','agentFinished'],tools:[tool],variables:['a']})).rejects.toMatchObject(expected);
});
