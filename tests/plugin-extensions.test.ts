import {expect,it} from 'vitest';
import {mounted,installAndEnable,pack,completedPack} from './fixtures/plugins/index.js';
import {input,observer} from './fixtures/session-sources.js';

it('routes two equal tool names in definition order, with independent variables and completion',async()=>{
  const {plugins,definition,script,requests,open,notices,calls}=await mounted();
  for(const id of ['test/a','test/b']){
    await installAndEnable(plugins,await pack({
      id,specVersion:'0.4',version:'1.0.0',name:id,
      runtime:{entry:'quickjs',path:'runtime/main.js',variables:['name'],dynamicContext:true,
        tools:[{name:'search',title:'Search',description:'Lookup'}]},
    },`({
      variables({providerId}){ if(providerId!=='test/a')throw Error('unused');return {name:providerId} },
      dynamicContext({providerId}){return [{key:'shared',title:'Context',retention:'history',content:providerId,dedup:true}]},
      tools:{search(args,{providerId}){return {text:'result '+providerId,references:[{refId:'shared'}]}}}
    })`));
  }
  await installAndEnable(plugins,await completedPack('test/h',"await ctx.events.emit({event:'done',data:{}})"));
  definition.plugins=['test/b','test/a'];
  definition.instructions=[{id:'main',content:"Name <%- variables['test/a'].name %>"}];
  script.push('search_test_b','search_test_a');
  expect((await open().run(input,observer)).status).toBe('completed');
  await expect.poll(()=>notices.map(n=>n.provider.providerId)).toEqual(['test/h']);
  expect(calls.filter(c=>c==='resolve')).toHaveLength(1);
  expect(requests).toHaveLength(3);
  expect(requests[0]!.tools.map(t=>t.name)).toEqual(['search_test_b','search_test_a']);
  expect(requests[0]!.messages.map(m=>m.content)).toEqual(['Name test/a','test/b','test/a','test']);
  const results=requests[2]!.messages.filter(m=>m.role==='toolResult');
  expect(results.map(m=>m.content[0]?.text)).toEqual(['result test/b','result test/a']);
  await open().execute(input);
  expect(requests.at(-1)!.messages.filter(m=>m.role==='toolResult').map(m=>m.toolName)).toEqual(['search_test_b','search_test_a']);
  await expect.poll(()=>notices.length).toBe(2);
  expect(notices[1]!.data).not.toHaveProperty('runId');
});

it('runs a standalone definition without reaching a world or preparing plugin capabilities',async()=>{
  const {definition,runtime,id,requests,calls}=await mounted();
  definition.plugins=[];
  definition.instructions=[{id:'literal',content:'Plain'}];
  const result=await runtime.execute({...input,modelConfigId:id});
  expect(result.text).toBe('output');
  expect(requests[0]!.tools).toEqual([]);
  expect(requests[0]!.messages.map(m=>m.content)).toEqual(['Plain','test']);
  expect(calls).toEqual(['resolve','model:'+id]);
});
