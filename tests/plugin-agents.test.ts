import {expect,it} from 'vitest';
import {mounted,pack} from './fixtures/plugins/index.js';
import {standard} from './fixtures/model-credentials.js';

const owner='demo/multi';
const entries=[
  {id:'alpha',path:'agents/alpha.json',install:true},
  {id:'beta',path:'agents/beta.json',install:true},
  {id:'gamma',path:'agents/gamma.json'},
  {id:'delta',path:'agents/delta.json',install:false},
];
const manifest={id:owner,name:'Multi',version:'1.0.0',specVersion:'0.4',agents:entries};
const library=(id:string)=>'plugin:'+owner+'#'+id;
const signal=new AbortController().signal;
function archive(meta:object=manifest,files:Record<string,string>={}){
  return pack(meta,'non-executable (no runtime declared)',{
    ...Object.fromEntries(entries.map(({id,path})=>[path,JSON.stringify({...standard,id,name:id,
      instructions:[{id:'main',content:id}]})])),...files});
}
it('installs only the requested copies, keeps all package agents callable, and isolates user edits',async()=>{
  const {plugins,presets,open,services,requests}=await mounted();
  services.resolve=presets.resolve;
  const preview=await plugins.inspect(()=>archive(),signal);
  expect(preview.agentChanges.map(a=>a.agentId)).toEqual([library('alpha'),library('beta')]);
  const installed=await plugins.confirm(preview.installId,signal);
  expect(installed.enabled).toBe(true);
  await plugins.enabled(owner,false);
  expect(installed.agents.map(a=>a.id)).toEqual(entries.map(a=>a.id));
  expect(()=>presets.resolve(owner+'#alpha')).toThrow('PLUGIN_INACTIVE');
  expect(()=>presets.resolve(library('gamma'))).toThrow('PRESET_MISSING');
  expect(()=>presets.resolve(library('delta'))).toThrow('PRESET_MISSING');
  const alpha=presets.details(library('alpha'));
  const beta=presets.details(library('beta'));
  presets.update(alpha.definition.id,{...alpha.definition,name:'mine',instructions:[]},{expectedRevision:alpha.revision});
  presets.remove(beta.definition.id,{expectedRevision:beta.revision});
  await plugins.enabled(owner,true);
  for(const {id} of entries){
    await open().execute({agentId:owner+'#'+id,input:'test'});
    expect(requests.at(-1)?.messages[0]?.content).toBe(id);
    expect(requests.at(-1)?.tools).toEqual([]);
  }
  expect(presets.resolve(library('alpha')).name).toBe('mine');
  expect(()=>presets.resolve(library('beta'))).toThrow('PRESET_MISSING');
  const peer='demo/other';
  const copy=await plugins.inspect(()=>archive({...manifest,id:peer,agents:entries.map(({id,path})=>({id,path}))}),signal);
  expect(copy.agentChanges).toEqual([]);
  await plugins.confirm(copy.installId,signal);
  await plugins.enabled(peer,true);
  expect(presets.resolve(peer+'#alpha').id).toBe(peer+'#alpha');
  const change=await plugins.inspect(()=>archive({...manifest,version:'1.0.1',agents:[
    {...entries[1],install:false},{...entries[2],install:true},
  ]}),signal);
  expect(change.agentChanges.map(a=>a.agentId)).toEqual([library('gamma')]);
  const next=await plugins.confirm(change.installId,signal);
  expect(()=>presets.resolve(owner+'#alpha')).toThrow('PRESET_MISSING');
  expect(()=>presets.resolve(library('beta'))).toThrow('PRESET_MISSING');
  await plugins.uninstall(owner,next.installationRevision,false);
  expect(presets.resolve(library('alpha')).name).toBe('mine');
  expect(presets.resolve(library('gamma')).name).toBe('gamma');
  expect(presets.resolve(peer+'#alpha').name).toBe('alpha');
});

it('rejects invalid declarations and invalid non-installed documents before issuing any preview',async()=>{
  const {plugins,presets}=await mounted();
  const first=entries[0]!;
  for(const invalid of [first,{...first,id:'other'},{...first,path:'agents/missing.json'},{...first,install:1},
    {...first,visibility:'public'},{...first,id:'a#b'},{...first,path:'../outside.json'}]){
    const agents=invalid===first?[first,first]:[invalid];
    await expect(plugins.inspect(()=>archive({...manifest,agents}),signal)).rejects.toThrow();
  }
  await expect(plugins.inspect(()=>archive(manifest,{'agents/gamma.json':'{}'}),signal)).rejects.toThrow();
  expect(plugins.list()).toEqual([]);
  expect(()=>presets.resolve(library('alpha'))).toThrow('PRESET_MISSING');
});

it('rolls back all installed copies and retains the old package when the last preview impact has changed',async()=>{
  const {plugins,presets,refs}=await mounted();
  await plugins.install(await archive());
  const before=await plugins.enabled(owner,true);
  const alpha=presets.details(library('alpha'));
  for(const change of ['references','revision']){
    const preview=await plugins.inspect(()=>archive({...manifest,version:'2.0.0'}),signal);
    const beta=presets.details(library('beta'));
    if(change==='references')refs.set(beta.definition.id,1);
    else presets.update(beta.definition.id,{...beta.definition,name:'new'},{expectedRevision:beta.revision});
    await expect(plugins.confirm(preview.installId,signal)).rejects.toThrow('PLUGIN_PRESET_CONFLICT');
    expect(plugins.list()[0]).toEqual(before);
    expect(presets.details(library('alpha'))).toEqual(alpha);
    expect(presets.resolve(owner+'#beta').name).toBe('beta');
  }
});
