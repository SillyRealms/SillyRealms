import {expect,it} from 'vitest';
import {service,stream} from './fixtures/server.js';
import {pack,manifest,mounted} from './fixtures/plugins/index.js';

const home='components/pages/Home.tsx',settings='components/Setting.tsx';
const example={id:'demo/pages',specVersion:'0.4',name:'Example',version:'1.0.0',pages:{home,settings},pinned:true};
const files={[home]:"import Widget from '../Widget';export default ()=> <Widget/>;",
  [settings]:"export default ()=> <p>private settings</p>;",'locales/en.json':'{"name":"English","description":"Hidden"}'};
it('isolates the two dependency graphs, nav projection, binding and pin events',async()=>{
  const {call,request}=await service();
  const path='/plugins/'+example.id;
  const {installId}=await call('/plugins/inspect','POST',await pack({...example,locales:{en:'locales/en.json'}},'',files));
  const {item}=await call('/plugins/install','POST',{installId});
  const navigation=()=>call('/plugins/navigation');
  expect(item.enabled).toBe(true);
  expect((await navigation()).items).toEqual([{id:item.id,name:'Example',installationRevision:item.installationRevision,
    page:'home',translations:{en:{name:'English'}}}]);
  await call(path+'/enabled','PATCH',{enabled:false});
  expect(await navigation()).toEqual({pinnedPlugins:[item.id],items:[]});
  const active=await call(path+'/enabled','PATCH',{enabled:true});
  const a=await call(path+'/pages/home'),b=await call(path+'/pages/settings');
  expect(a.items).toHaveLength(2);
  expect(b.items).toHaveLength(1);
  expect(JSON.stringify(a.items)).not.toContain('private settings');
  expect(JSON.stringify(b.items)).toContain('private settings');
  for(const invalid of ['pages/other','setting'])await expect(call(path+'/'+invalid)).rejects.toThrow();
  const headers={'X-SR-Binding':a.binding.token},key={scope:'data',scopeId:'',key:'abc'};
  await call(path+'/data/set','POST',{...key,value:'shared'},headers);
  expect(await call(path+'/data/get','POST',key,{'X-SR-Binding':b.binding.token})).toMatchObject({value:'shared'});
  for(const endpoint of ['/plugins/navigation',path+'/pages',path+'/pages/settings'])
    await expect(call(endpoint,'GET',undefined,headers)).rejects.toThrow();
  const events=stream(await request('/plugins/updates'));
  try{
    await events.until('updates');
    await call(path+'/pinned','PATCH',{installationRevision:item.installationRevision,pinned:false});
    expect(await events.until('updates')).toEqual({count:0,id:item.id,reason:'pin'});
    expect((await call(path+'/pages')).item.instanceId).toBe(active.instanceId);
  }finally{await events.cancel();}
  await call(path+'/enabled','PATCH',{enabled:false});
  await expect(call(path+'/data/get','POST',key,headers)).rejects.toThrow();
});

it('keeps settings accessible without a home and rejects default and manual pins',async()=>{
  const {call}=await service();
  const settingsOnly={...example,pages:{settings}};
  await expect(call('/plugins/inspect','POST',await pack(settingsOnly,'',files))).rejects.toThrow('INVALID_REQUEST');
  const {installId}=await call('/plugins/inspect','POST',await pack({...settingsOnly,pinned:false},'',files));
  const {item}=await call('/plugins/install','POST',{installId});
  const path='/plugins/'+item.id;
  const pin=(pinned:boolean)=>call(path+'/pinned','PATCH',{installationRevision:item.installationRevision,pinned});
  await expect(pin(true)).rejects.toThrow('PLUGIN_PAGE_MISSING');
  await call(path+'/enabled','PATCH',{enabled:true});
  await expect(pin(true)).rejects.toThrow('PLUGIN_PAGE_MISSING');
  await pin(false);
  expect(await call('/plugins/navigation')).toEqual({pinnedPlugins:[],items:[]});
  expect((await call(path+'/pages/settings')).items).toHaveLength(1);
  await expect(call(path+'/pages/home')).rejects.toThrow('PLUGIN_PAGE_MISSING');
});

it('retains user order across toggles, replacement, page removal and failed updates, clearing on uninstall',async()=>{
  const {plugins}=await mounted();
  const put=(fields:object={})=>pack({...example,...fields},'',files).then(zip=>plugins.install(zip));
  const a=await put(),b=await put({id:'demo/b',pages:{home}});
  const pin=(item:typeof a,value:boolean)=>plugins.pin(item.id,item.installationRevision,value);
  const order=()=>plugins.navigation().pinnedPlugins;
  await Promise.all([pin(a,true),pin(a,true)]);
  expect(order()).toEqual([a.id,b.id]);
  await plugins.enabled(a.id,true);
  await plugins.enabled(b.id,true);
  await plugins.enabled(a.id,false);
  expect(plugins.navigation().items.map(i=>[i.id,i.page])).toEqual([[b.id,'home']]);
  await plugins.enabled(a.id,true);
  expect(plugins.navigation().items.map(i=>[i.id,i.page])).toEqual([[a.id,'home'],[b.id,'home']]);
  await pin(a,false);
  const replaced=await put();
  expect(order()).toEqual([b.id]);
  await expect(pin(a,true)).rejects.toThrow('PLUGIN_INSTALL_CONFLICT');
  await pin(replaced,true);
  await put({version:'2.0.0',pinned:false});
  expect(order()).toEqual([b.id,a.id]);
  await expect(put({pages:{home:'components/Missing.tsx'}})).rejects.toThrow();
  const onlySettings=await put({pages:{settings},pinned:false});
  expect(order()).toEqual([b.id,a.id]);
  expect(plugins.navigation().items.map(i=>i.id)).toEqual([b.id]);
  await expect(pin(onlySettings,true)).rejects.toThrow('PLUGIN_PAGE_MISSING');
  await put({pages:{home},pinned:false});
  expect(plugins.navigation().items.map(i=>i.id)).toEqual([b.id,a.id]);
  const removed=await put({pinned:false,pages:undefined,ui:manifest.ui});
  expect(order()).toEqual([b.id,a.id]);
  expect(plugins.navigation().items.map(i=>i.id)).toEqual([b.id]);
  await expect(pin(removed,true)).rejects.toThrow('PLUGIN_PAGE_MISSING');
  await plugins.uninstall(a.id,removed.installationRevision,false);
  expect(order()).toEqual([b.id]);
  await put();
  expect(order()).toEqual([b.id,a.id]);
});

it('rolls back the initial pin if preset installation fails in the same transaction',async()=>{
  const {plugins}=await mounted(()=>{throw Error('PRESET_ABORT');});
  await expect(plugins.install(await pack({...manifest,pages:{home},pinned:true},undefined,files))).rejects.toThrow('PRESET_ABORT');
  expect(plugins.list()).toEqual([]);
  expect(plugins.navigation()).toEqual({items:[],pinnedPlugins:[]});
});
