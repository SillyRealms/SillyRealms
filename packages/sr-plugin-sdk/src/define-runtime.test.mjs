import assert from 'node:assert/strict';
import test from 'node:test';
import {createDefineRuntime} from './define-runtime.ts';

const spec={
  variables:['region','season'],dynamicContext:true,
  tools:[{name:'forecast',arguments:{place:'string'}}],
  hooks:['afterModelRequest','agentFinished','runDeleted'],
};

test('each setup returns an independent PluginEntry and preserves handler identity',async()=>{
  const defineRuntime=createDefineRuntime(spec);
  const calls=[];
  const forecast=async({place})=>({text:place});
  const deleted=({sessionId})=>calls.push(sessionId);
  const registerTools=plugin=>plugin.tool('forecast',forecast);
  const setup=plugin=>{
    plugin.variables(()=>({region:'星潮群岛'}));
    plugin.dynamicContext(scope=>[{key:'island',title:'天气',content:scope.input,retention:'temporary'}]);
    registerTools(plugin);
    plugin.hook('runDeleted',deleted);
    plugin.hook('afterModelRequest',()=>{});
    plugin.hook('agentFinished',async()=>{});
  };
  const first=defineRuntime(setup),second=defineRuntime(setup);
  assert.notEqual(first,second);
  assert.notEqual(first.hooks,second.hooks);
  assert.notEqual(first.tools,second.tools);
  assert.equal(first.hooks.runDeleted,deleted);
  assert.equal(first.tools.forecast,forecast);
  assert.deepEqual(calls,[]);
  assert.deepEqual(first.variables(),{region:'星潮群岛'});
  assert.equal(first.dynamicContext({input:'晴'})[0].content,'晴');
  assert.deepEqual(await second.tools.forecast({place:'岛'}),{text:'岛'});
  first.hooks.runDeleted({sessionId:'s'});
  assert.deepEqual(calls,['s']);
});

const handler=()=>{};
for(const [runtime,register,key,path] of [
  [{variables:['region']},(p,h)=>p.variables(h),'variables','variables'],
  [{dynamicContext:true},(p,h)=>p.dynamicContext(h),'dynamicContext','dynamicContext'],
  [{tools:[{name:'forecast'}]},(p,h)=>p.tool('forecast',h),'tools.forecast','tools[0].name'],
  [{hooks:['agentFinished']},(p,h)=>p.hook('agentFinished',h),'hooks.agentFinished','hooks[0]'],
]){
  test('validates '+key+' and reports its manifest location',()=>{
    const defineRuntime=createDefineRuntime(runtime);
    const error=(reason,location=path)=>e=>e.message.includes(reason)&&e.message.includes(key)&&
      e.message.includes('manifest.json: runtime.'+location);
    assert.throws(()=>defineRuntime(()=>{}),error('Missing'));
    assert.throws(()=>defineRuntime(p=>register(p,1)),error('function'));
    assert.throws(()=>defineRuntime(p=>{register(p,handler);register(p,handler);}),error('Duplicate'));
    assert.throws(()=>createDefineRuntime({})(p=>register(p,handler)),error('Undeclared',key.split('.')[0]));
    let delayed;
    const entry=defineRuntime(plugin=>{
      register(plugin,handler);
      delayed=()=>register(plugin,handler);
    });
    assert.deepEqual(Object.keys(entry),[key.split('.')[0]]);
    assert.throws(delayed,error('closed'));
  });
}

test('rejects undeclared names and identifies the exact missing member',()=>{
  const defineRuntime=createDefineRuntime({hooks:spec.hooks});
  for(const removed of ['userPromptSubmitted','runInterruptRequested','runSettled','runCompleted','beforeToolUse','afterToolUse'])
    assert.throws(()=>defineRuntime(p=>p.hook(removed,handler)),/Undeclared handler/);
  assert.throws(()=>defineRuntime(p=>p.hook('run.deleted',handler)),/Undeclared.*run\.deleted.*runtime\.hooks/);
  assert.throws(()=>defineRuntime(p=>p.hook('afterModelRequest',handler)),/Missing.*agentFinished.*runtime\.hooks\[1\]/);
  assert.throws(()=>createDefineRuntime({tools:[{name:'a'},{name:'a'}]}),/Duplicate.*tools\.a.*tools\[1\]/);
});

test('setup closes immediately on error or asynchronous return, without poisoning later calls',async()=>{
  const defineRuntime=createDefineRuntime({variables:['region']});
  let saved;
  assert.throws(()=>defineRuntime(plugin=>{saved=plugin;throw Error('broken');}),/broken/);
  assert.throws(()=>saved.variables(handler),/closed/);
  let delayed;
  assert.throws(()=>defineRuntime(async plugin=>{
    await Promise.resolve();
    delayed=()=>plugin.variables(handler);
  }),/synchronous/);
  await Promise.resolve();
  assert.throws(delayed,/closed/);
  assert.equal(defineRuntime(plugin=>plugin.variables(handler)).variables,handler);
});
