import {spawnSync} from 'node:child_process';
import {mkdir,mkdtemp,readFile,rm,symlink,truncate,writeFile} from 'node:fs/promises';
import {existsSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {dirname,join} from 'node:path';
import {expect,it,onTestFinished} from 'vitest';
import {modelServer} from './fixtures/model-server.js';
import {standard} from './fixtures/model-credentials.js';
import {installZip} from './fixtures/plugins/index.js';
import {service,sse,stream} from './fixtures/server.js';

const identity={id:'demo/weather',specVersion:'0.4',name:'Weather',version:'1.0.0'};
const runtime={entry:'quickjs',path:'runtime/main.js',hooks:['agentFinished']};

async function project(manifest:object){
  const root=await mkdtemp(join(tmpdir(),'sr-author-'));
  onTestFinished(()=>rm(root,{recursive:true,force:true}));
  const put=async(path:string,source:string)=>{
    await mkdir(dirname(join(root,path)),{recursive:true});
    await writeFile(join(root,path),source);
  };
  await put('manifest.json',JSON.stringify(manifest));
  function cli(action:string,success=true){
    const {status,stdout,stderr}=spawnSync(process.execPath,['tools/cli/index.mjs','plugin',action,root],
      {encoding:'utf8',timeout:20000});
    expect(status,stdout+stderr).toBe(success?0:1);
    return (success?stdout:stderr).trim();
  }
  return {root,cli,put};
}

it('builds a typed multi-file runtime from the current manifest and calls it through the normal installer and agent',async()=>{
  const manifest={...identity,agents:[{id:'story',path:'agents/story.json'}],runtime:{
    ...runtime,variables:['region','season'],dynamicContext:true,
    tools:[{name:'forecast',title:'Weather forecast',description:'Check weather',arguments:{place:'string'}}],
  }};
  const {cli,put,root}=await project(manifest);
  await put('agents/story.json',JSON.stringify({...standard,id:'story',plugins:[identity.id],useWorld:false,
    instructions:[{id:'main',content:"<%- variables['demo/weather'].region %>"}]}));
  expect(JSON.parse(cli('inspect')).runtime).toEqual(manifest.runtime);
  cli('types');
  const generated=join(root,'runtime/generated');
  const schema=JSON.parse(await readFile(join(generated,'manifest.schema.json'),'utf8'));
  expect(schema.properties.specVersion.const).toBe('0.4');
  const entry=await readFile(join(generated,'runtime.ts'),'utf8');
  expect(entry).toContain('forecast');
  expect(entry).not.toContain('Weather forecast');
  await put('runtime/generated/runtime.ts','throw Error("stale generated file")');
  await put('runtime/forecast.ts',`import type {Plugin} from './generated/runtime'
    export function bind(plugin:Plugin){
      plugin.tool('forecast',({place})=>({text:'forecast: '+place.toUpperCase()}))
    }`);
  await put('runtime/main.ts',`import {defineRuntime} from './generated/runtime'
    import {bind} from './forecast'
    if ('process' in globalThis) throw Error('Unexpected Node host')
    export default defineRuntime(plugin=>{
      plugin.variables(()=>({region:'archipelago'}))
      plugin.dynamicContext(scope=>[{key:'sail',title:'Sail',content:'wind-'+scope.input,retention:'temporary'}])
      plugin.hook('agentFinished',()=>{})
      bind(plugin)
    })`);
  expect(cli('validate')).toContain('demo/weather 1.0.0 OK');
  expect(existsSync(join(root,'dist'))).toBe(false);
  const zip=await readFile(cli('build'));
  expect(existsSync(join(root,runtime.path))).toBe(false);
  expect(await readFile(join(generated,'runtime.ts'),'utf8')).toContain('stale generated');
  const model=await modelServer({name:'forecast_demo_weather',args:{place:'port'}},'ok');
  const {call,request,setup}=await service(model.url);
  const {runs}=await setup();
  await installZip(call,zip);
  const job=stream(await request(runs,'POST',{agentId:identity.id+'#story',input:'sail'},sse));
  expect(await job.until('result')).toMatchObject({status:'completed'});
  const messages=JSON.stringify(model.requests[1]?.payload.messages);
  for(const value of ['archipelago','wind-sail','forecast: PORT'])expect(messages).toContain(value);
},45000);

it('uses QuickJS for raw JS and generated JS modules and reports declaration mismatches without writing a ZIP',async()=>{
  const {cli,put,root}=await project({...identity,runtime});
  await put(runtime.path,'({hooks:{agentFinished(){}}})');
  expect(cli('validate')).toContain('OK');
  await put(runtime.path,'({hooks:{}})');
  expect(cli('build',false)).toMatch(/PLUGIN_DECLARATION_MISMATCH.*runtime.hooks.0.*hooks.agentFinished.*missing/);
  const source=`import {defineRuntime} from './generated/runtime'
    import {bind} from './hooks'
    export default defineRuntime(plugin=>{ bind(plugin) })`;
  await put(runtime.path,source);
  await put('runtime/hooks.js',`/** @param {import('./generated/runtime').Plugin} plugin */
    export function bind(plugin){ plugin.hook('agentFinished',()=>{}) }`);
  expect(cli('validate')).toContain('OK');
  await put(runtime.path,source.replace('bind(plugin)','bind(plugin); bind(plugin)'));
  expect(cli('build',false)).toMatch(/runtime.hooks.0.*hooks.agentFinished.*duplicate/);
  expect(existsSync(join(root,'dist'))).toBe(false);
},45000);

it('rejects old manifests, invalid parameters, missing files and external inputs without executing author code',async()=>{
  const {cli,put,root}=await project({...identity,specVersion:'0.2',runtime});
  expect(cli('types',false)).toContain('PLUGIN_SPEC_UNSUPPORTED');
  await put('manifest.json',JSON.stringify({...identity,runtime:{...runtime,
    tools:[{name:'query',title:'Query',description:'Query',arguments:{count:'number'}}]}}));
  await put('runtime/main.ts',`import {defineRuntime} from './generated/runtime'
    export default defineRuntime(p=>{ p.tool('query',({count})=>({text:count.toUpperCase()})) })`);
  const invalid=cli('validate',false);
  expect(invalid).toMatch(/main.ts.*toUpperCase.*number/);
  expect(invalid).toContain('manifest.json: runtime.tools (query)');
  await put('runtime/main.ts',`import {defineRuntime} from './generated/runtime'
    export default defineRuntime(p=>{ p.hook('run.completed',()=>{}) })`);
  expect(cli('validate',false)).toContain('manifest.json: runtime.hooks (run.completed)');
  await put('runtime/main.ts',"import x from 'node:fs'; export default x");
  expect(cli('validate',false)).toContain('node:fs');
  await put('runtime/main.ts',"/// <reference types='node' />\nexport default {}");
  expect(cli('validate',false)).toContain('Unsupported reference directive');
  await put('runtime/main.ts',"import type {Other} from '../../outside'; export default {}");
  expect(cli('validate',false)).toContain('Unsupported runtime import: ../../outside');
  await put('manifest.json',JSON.stringify({...identity,agents:[{id:'story',path:'agents/story.json'}]}));
  expect(cli('build',false)).toContain('agents/story.json');
  await symlink(root,join(root,'agents'),'junction');
  expect(cli('build',false)).toContain('unsafe');
  expect(existsSync(join(root,'dist'))).toBe(false);
},45000);

it('inspects version requirements without executing runtime and bounds package reads before compression',async()=>{
  const {root,put,cli}=await project({...identity,minHostVersion:'999.0.0'});
  await put('skills/note/SKILL.md','---\ndescription: A note\n---\nRead this note.');
  expect(JSON.parse(cli('inspect'))).toMatchObject({minHostVersion:'999.0.0',skills:[{name:'note'}]});
  expect(cli('types')).toContain('999.0.0');
  expect(cli('build',false)).toContain('HOST_VERSION_UNSUPPORTED');
  await put('manifest.json',JSON.stringify(identity));
  expect(cli('validate')).toContain('OK');
  await put('assets/large','');
  await truncate(join(root,'assets/large'),256*1024*1024);
  expect(cli('build',false)).toMatch(/PLUGIN_SIZE_LIMIT.*assets\/large/);
  expect(existsSync(join(root,'dist'))).toBe(false);
},45000);

it('packages both independent TSX page graphs and shared imports, reporting the missing page precisely',async()=>{
  const pages={home:'components/views/Home.tsx',settings:'components/Settings.tsx'};
  const {cli,put}=await project({...identity,pages,pinned:true});
  await put(pages.home,"import Shared from '../Shared';export default ()=> <Shared/>;");
  await put(pages.settings,"import Shared from './Shared';export default ()=> <Shared/>;");
  await put('components/Shared.tsx','export default ()=> <p>shared</p>;');
  expect(JSON.parse(cli('inspect'))).toMatchObject({pages,pinned:true});
  const {call}=await service();
  await installZip(call,await readFile(cli('build')));
  for(const page of ['home','settings']){
    const data=await call('/plugins/'+identity.id+'/pages/'+page);
    expect(data.items).toHaveLength(2);
    expect(JSON.stringify(data.items)).toContain('shared');
  }
  await put('manifest.json',JSON.stringify({...identity,pages:{...pages,home:'components/Missing.tsx'}}));
  expect(cli('validate',false)).toContain('components/Missing.tsx');
});
