import {expect,it} from 'vitest';
import {parsePreset} from './index.js';

const base={specVersion:'1.1',id:'story',name:'Story',useWorld:false,plugins:[],instructions:[],
  context:{maxContextTokens:8192,maxOutputTokens:512}};

it('requires a single complete definition with explicit World selection and ordered dependencies',()=>{
  const plugins=['alice/two','alice/one'];
  expect(parsePreset({...base,plugins}).plugins).toEqual(plugins);
  expect(parsePreset(base).plugins).toEqual([]);
  for(const key of Object.keys(base)){
    expect(()=>parsePreset(Object.fromEntries(Object.entries(base).filter(([k])=>k!==key)))).toThrow();
  }
  for(const extra of [
    {useWorld:'false'},{type:'narrative'},{plugins:'all'},{plugins:{}},{plugins:['a/a','a/a']},{plugins:[{id:'alice/one'}]},
    {providerType:'world'},{providerId:'alice/one'},{skills:[]},{tools:[]},{dynamicContext:[]},{specVersion:'1.0'}
  ])expect(()=>parsePreset({...base,...extra})).toThrow();
});

it('rejects active undeclared variables even under optional access without adding dependencies',()=>{
  const node={id:'intro',content:'<%- variables["alice/weather"]?.name %>'};
  expect(()=>parsePreset({...base,instructions:[node]})).toThrow('PLUGIN_DEPENDENCY_REQUIRED');
  expect(parsePreset({...base,instructions:[{...node,enabled:false}]}).plugins).toEqual([]);
  expect(parsePreset({...base,instructions:[node],plugins:['alice/weather']}).plugins).toEqual(['alice/weather']);
});
