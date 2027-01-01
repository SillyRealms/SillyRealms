import {randomUUID} from 'node:crypto';
import type {CatalogEntry} from './files.js';
import type {Preset,PresetImpact} from '../agent-definitions/index.js';
import type {PluginDataAPI,PluginSource,PluginPage} from '@sillyrealms/contracts/plugin';
import type {Storage} from '../../infra/sqlite/connection.js';
import {preparePackage,type Package} from './files.js';
import {location,stagePackage,cleanCandidates,withdraw} from './archive.js';
import {createGitHub,type GitHub} from '../../infra/github/index.js';
import {hint,updateChecks,type Install} from './update.js';
import {installations,type Stage} from './installation.js';
import {stagePreinstall,type Preinstallation} from './preinstall.js';
import {matchesRepository,origin,publicOrigin,type Origin} from './github.js';
import {pluginId} from './manifest.js';
import {installed} from './store.js';
import {privateData,hasPrivateData,clearPrivateData} from './data.js';
export {preinstalledPlugin} from './preinstall.js';
export {schema,addPluginPins} from './store.js';
export {inspectScript} from './signature.js';
export {parseManifest} from './manifest.js';
export type {Package} from './files.js';

type Row={id:string;version:string;source:PluginSource;enabled:boolean;install:Install & {revision:string}};
const priority:Record<PluginSource,number>={github:0,local:1};
type Loaded=Row & {bundle?:Package;instanceId?:string;failure?:string};
export interface Host {
  inUse(id:string):boolean;
  inspect(bundle:Package,signal:AbortSignal):Promise<void>;
  prepareAttachment(bundle:Package,data:PluginDataAPI,instance:string):(()=>()=>Promise<void>)|undefined;
  installPreset(preset:Preset,source:string,expected?:PresetImpact):void;
}
type Archive=Parameters<typeof stagePackage>[1];
type Registration={github?:GitHub;preinstalled?:Preinstallation[];onManual?:(id:string)=>void;changed?:()=>void;preset?:(id:string,owner:string)=>PresetImpact};
type InstallOrigin={source:'github';github:Origin}|{source:'local'};
function external(github?:Origin):InstallOrigin{return github?{source:'github',github}:{source:'local'};}
type ImportOptions={github?:Origin;signal?:AbortSignal};
export function createPlugins(db:Storage,root:string,host:Host,{github:client=createGitHub(root),preinstalled=[],onManual,changed,preset}:Registration={}) {
  if(new Set(preinstalled.map(p=>p.id)).size!==preinstalled.length)throw Error('PLUGIN_ID_CONFLICT');
  function displayOrder(a:string,b:string){
    const rank=(id:string)=>priority[items.get(id)?.source??'local'];
    return rank(a)-rank(b)||(a<b?-1:a>b?1:0);
  }
  const readers=new Map<Package,Promise<void>>();
  const records=installed(db),items=new Map<string,Loaded>(),revoke=new Map<string,()=>Promise<void>>();
  const timers=new Map<string,Promise<void>>();
  const closing=new AbortController();
  const candidates=installations(root,{current:id=>items.get(id),extension,preset,
    retained:id=>hasPrivateData(db,id),inUse:host.inUse},closing.signal,client.request);
  type Notice={count:number;id?:string;reason:'snapshot'|'upgrade'|'catalog'|'pin'};
  const listeners=new Set<(event:Notice)=>void>();
  const updates=new Map<string,string>();
  function observe(fn:(event:Notice)=>void){
    listeners.add(fn);
    fn({count:updates.size,reason:'snapshot'});
    return ()=>listeners.delete(fn);
  }
  function notify(id:string,reason:Notice['reason']='upgrade'){
    const item=items.get(id);
    const previous=updates.get(id),version=item&&hint(item)?.version;
    if(version)updates.set(id,version);
    else updates.delete(id);
    if(reason==='upgrade'&&previous===version)return;
    for(const send of listeners){
      try{send({count:updates.size,id,reason});}catch{listeners.delete(send);}
    }
  }
  const checks=updateChecks(client,items,notify,closing.signal);
  let readyCalled=false;
  function ready(shutdown?:AbortSignal){
    if(readyCalled||closing.signal.aborted||shutdown?.aborted)return;
    readyCalled=true;
    shutdown?.addEventListener('abort',()=>closing.abort(),{once:true});
    void checks.check(false);
  }
  async function inspect(...args:Parameters<typeof candidates.inspect>){
    const target=args[2]&&items.get(args[2]);
    try{return await candidates.inspect(...args);}
    catch(error){
      if(target&&target.install.github)checks.invalidate(target,error);
      throw error;
    }
  }
  function announceChange(){
    try{changed?.();}catch{console.error({code:'PLUGIN_NOTIFICATION_FAILED'});}
  }
  let started=false;
  const disposed=new Set<Promise<void>>();
  function track(pending:Promise<void>){
    disposed.add(pending);
    void pending.then(()=>disposed.delete(pending),()=>{disposed.delete(pending);console.error({code:'PLUGIN_CLEANUP_FAILED'});});
  }
  function retire(id:string){
    const fn=revoke.get(id);
    if(fn){
      revoke.delete(id);
      const pending=fn();
      track(pending);
      const pkg=items.get(id)?.bundle;
      if(pkg){
        readers.set(pkg,pending);
        void pending.then(()=>readers.delete(pkg),()=>readers.delete(pkg));
      }
    }
  }
  async function serial<T>(id:string,task:()=>Promise<T>){
    const prior=timers.get(id)??Promise.resolve();
    const work=prior.then(()=>{closing.signal.throwIfAborted();return task();});
    const done=work.then(()=>{},()=>{});
    timers.set(id,done);
    try{return await work;}finally{if(timers.get(id)===done)timers.delete(id);}
  }
  function requireItem(id:string){
    const item=items.get(id);
    if(!item)throw Error('PLUGIN_NOT_FOUND');
    return item;
  }
  function requireActive(id:string,instanceId?:string){
    const item=requireItem(id);
    if(!item.instanceId||instanceId!==undefined&&instanceId!==item.instanceId)throw Error('PLUGIN_INACTIVE');
    return item.instanceId;
  }
  async function available(id:string,version:string){
    const bundle=await preparePackage(location(root,id,version),closing.signal);
    if(bundle.manifest.id!==id||bundle.manifest.version!==version)throw Error('PLUGIN_ID_MISMATCH');
    return bundle;
  }
  function commit(row:Row,result:Package|string,write:boolean,installing=false,expected?:(PresetImpact|undefined)[]) {
    closing.signal.throwIfAborted();
    const item:Loaded=typeof result==='string'?{...row,failure:result}:{...row,bundle:result};
    const {bundle}=item;
    if(row.enabled&&bundle)item.instanceId=randomUUID();
    const attach=item.instanceId&&bundle?host.prepareAttachment(bundle,privateData(db,row.id),item.instanceId):undefined;
    if(write)db.transaction(()=>{
      if(installing)records.put(row.id,row.version,row.source,row.enabled,row.install.github);
      else records.enable(row.id,row.enabled);
      if(installing&&!items.has(row.id)&&bundle?.manifest.pinned)records.pin(row.id,true);
      if(installing)bundle?.presets.forEach((def,i)=>host.installPreset(def,row.id,expected?.[i]));
    });
    retire(row.id);
    items.set(row.id,item);
    if(attach)revoke.set(row.id,attach());
    notify(item.id,'catalog');
    if(started)announceChange();
  }
  async function load(row:Row,write=false){
    let pkg:Package;
    try {
      if(row.source==='github'&&!row.install.github)throw Error('GITHUB_PLUGIN_ID_MISMATCH');
      pkg=await available(row.id,row.version);
      if(row.enabled)await host.inspect(pkg,closing.signal);
    }catch(error){
      const code=error instanceof Error?error.message:'';
      const failure=code==='PLUGIN_SPEC_UNSUPPORTED'||code==='GITHUB_PLUGIN_ID_MISMATCH'||code==='PLUGIN_DECLARATION_MISMATCH'
        ?code:'PLUGIN_LOAD_FAILED';
      return commit(row,failure,write);
    }
    commit(row,pkg,write);
  }
  function describe(item:Loaded){
    const {github}=item.install;
    const newRelease=hint(item);
    const pkg=item.bundle,info=pkg?.catalogInfo;
    return structuredClone({source:item.source,installationRevision:item.install.revision,
      ...github&&{github:publicOrigin(github)},
      ...newRelease&&{newRelease},
      id:item.id,version:item.version,enabled:item.enabled,instanceId:item.instanceId??null,
      error:item.failure??null,manifest:pkg?.manifest??null,translations:pkg?.translations??{},
      agents:pkg?.manifest.agents?.map(({id,install})=>{
        const definition=pkg.agents.get(id)!;
        return {id,agentId:definition.id,name:definition.name,install:!!install};
      })??[],
      variables:info?.variables??[],
      dynamicContext:!!info?.dynamicContext,tools:info?.tools??[],skills:info?.skills??[],hooks:info?.hooks??[],
    });
  }
  // Readers from earlier disables can share this installation's directory.
  // Once relocated they must never follow a later installation of the same ID.
  function relocateReaders(id:string,backup:string){
    const drains:Promise<void>[]=[];
    for(const [pkg,done] of readers){
      if(pkg.manifest.id!==id)continue;
      pkg.relocate(backup);
      drains.push(done);
      readers.delete(pkg);
    }
    return drains;
  }
  function uninstall(id:string,revision:string,deleteData:boolean){
    return serial(id,async()=>{
      const item=requireItem(id);
      if(item.install.revision!==revision)throw Error('PLUGIN_UNINSTALL_CONFLICT');
      // No await between checking *all* registrations and withdrawing this one.
      if(deleteData&&host.inUse(id))throw Error('PLUGIN_IN_USE');
      const files=withdraw(root,id,item.version,()=>db.transaction(()=>{
        records.remove(id);
        records.pin(id,false);
        if(deleteData)clearPrivateData(db,id);
      }));
      retire(id);
      items.delete(id);
      checks.remove(item);
      candidates.invalidate(id);
      const drains=relocateReaders(id,files.backup);
      track(Promise.allSettled(drains).then(files.cleanup));
      notify(id,'catalog');
      announceChange();
    });
  }
  type Confirmation=Pick<Awaited<ReturnType<typeof candidates.claim>>,'prior'|'impacts'|'checkedAt'>;
  async function publish(stage:Stage,signal:AbortSignal,from:InstallOrigin,confirmation?:Confirmation,seeding=false){
    const {source}=from;
    const github=from.source==='github'?from.github:undefined;
    let deferred=false;
    try {
      const {id,version}=stage.candidate.manifest;
      if(github&&!matchesRepository(id,github.repository))throw Error('GITHUB_PLUGIN_ID_MISMATCH');
      return await serial(id,async()=>{
        const prior=items.get(id);
        if(confirmation&&confirmation.prior!==prior)throw Error('PLUGIN_INSTALL_CONFLICT');
        const enabled=prior?.enabled??false;
        signal.throwIfAborted();
        await host.inspect(stage.candidate,signal);
        signal.throwIfAborted();
        const install={github,revision:randomUUID()};
        if(started&&!seeding)onManual?.(id);
        const backup=stage.publish(prior?.version,bundle=>commit({id,version,enabled,source,install},bundle,true,true,confirmation?.impacts));
        if(prior)checks.remove(prior);
        checks.installed(requireItem(id),confirmation?.checkedAt);
        const drains=backup?relocateReaders(id,backup):[];
        if(drains.length){
          deferred=true;
          track(Promise.allSettled(drains).then(stage.cleanup));
        }
        return describe(requireItem(id));
      });
    }finally{if(!deferred)await stage.cleanup();}
  }
  function data(id:string,instance?:string){
    if(!requireItem(id).bundle)throw Error('PLUGIN_INACTIVE');
    const expected=requireActive(id,instance);
    const storage=privateData(db,id);
    const current=()=>{requireActive(id,expected);return storage;};
    const api:PluginDataAPI={get:q=>current().get(q),list:q=>current().list(q),set:q=>current().set(q),delete:q=>current().delete(q)};
    return api;
  }
  function extension(id:string):CatalogEntry|undefined{
    const item=items.get(id);
    if(!item)return;
    const info=item.bundle?.catalogInfo;
    if(!info)return {id,title:id,source:item.source,enabled:false,failed:true,variables:[],dynamicContext:false,hooks:[],tools:[],skills:[]};
    return {...info,source:item.source,enabled:!!item.instanceId};
  }
  async function preinstall(item:Preinstallation){
    if(records.exists(item.id))return;
    const signal=closing.signal;
    const github=origin.parse(item);
    const stage=await stagePreinstall(root,item,await item.open(),signal);
    const impacts:PresetImpact[]=[];
    try{
      for(const agent of stage.candidate.presets){
        const impact=preset?.(agent.id,item.id);
        if(!impact||impact.revision!==null)throw Error('PLUGIN_PRESET_CONFLICT');
        impacts.push(impact);
      }
    }catch(error){await stage.cleanup();throw error;}
    await publish(stage,signal,{source:'github',github},{prior:undefined,impacts},true);
  }
  async function install(bytes:Archive,options:ImportOptions={}){
    const signal=AbortSignal.any([closing.signal,...options.signal?[options.signal]:[]]);
    return publish(await stagePackage(root,bytes,signal),signal,external(options.github));
  }
  function navigation(){
    const pinnedPlugins=records.pins();
    return {pinnedPlugins,items:pinnedPlugins.flatMap(id=>{
      const item=items.get(id),bundle=item?.bundle;
      if(!item?.instanceId||!bundle?.manifest.pages?.home)return [];
      const {name,icon}=bundle.manifest;
      const translations=Object.fromEntries(Object.entries(bundle.translations).map(([locale,{name}])=>[locale,{name}]));
      return [{id,page:'home' as const,name,icon,translations,installationRevision:item.install.revision}];
    })};
  }
  function pin(id:string,revision:string,pinned:boolean){
    return serial(id,async()=>{
      const item=requireItem(id);
      if(item.install.revision!==revision)throw Error('PLUGIN_INSTALL_CONFLICT');
      if(pinned&&!item.bundle?.manifest.pages?.home)throw Error('PLUGIN_PAGE_MISSING');
      records.pin(id,pinned);
      notify(id,'pin');
    });
  }
  return {requireActive,data,navigation,pin,extension,displayOrder,ready,observe,install,
    status(id:string):'missing'|'disabled'|'failed'|'active'{
      const item=items.get(id);
      return !item?'missing':!item.enabled?'disabled':item.instanceId?'active':'failed';
    },
    packageAgent(id:string,localId:string){
      const item=requireItem(id);
      requireActive(id);
      const definition=item.bundle?.agents.get(localId);
      if(!definition)throw Error('PRESET_MISSING');
      return {definition,revision:item.install.revision};
    },
    check:checks.check,retryAt:client.retryAt,inspect,cancel:candidates.cancel,uninstall,
    async confirm(id:string,request:AbortSignal){
      const signal=AbortSignal.any([closing.signal,request]);
      const entry=await candidates.claim(id);
      return publish(entry.stage,signal,external(entry.github),entry);
    },
    async preinstall(id:string){
      const item=preinstalled.find(p=>p.id===id);
      if(item)await preinstall(item);
    },
    async start(){
      await cleanCandidates(root);
      const rows=records.list();
      client.files.prune(rows.filter(r=>r.install.github).map(r=>r.id));
      for(const row of rows){
        pluginId.parse(row.id);
        const install={...row.install,revision:randomUUID()};
        checks.restore({...row,install});
        await serial(row.id,()=>load({...row,install}));
      }
      started=true;
    },
    uiFailures(registered:ReadonlySet<string>){
      const failed:string[]=[];
      for(const [id,item] of items){
        if(item.enabled&&!registered.has(id)&&(!item.bundle||item.bundle.manifest.ui))failed.push(id);
      }
      return failed.sort(displayOrder);
    },
    async close(){
      closing.abort();
      listeners.clear();
      await Promise.all([candidates.close(),checks.drain()]);
      for(const id of revoke.keys())retire(id);
      await Promise.all([...timers.values(),...disposed]);
      items.clear();
    },
    identity(id:string){
      const {version,bundle}=requireItem(id);
      return {name:bundle?.manifest.name??id,version};
    },
    assetSources:()=>[...items.keys()].sort(displayOrder).flatMap(id=>{
      const {bundle,instanceId,version}=requireItem(id);
      return bundle&&instanceId?[{id,version,revision:instanceId,...bundle.assets()}]:[];
    }),
    list:()=>[...items.keys()].sort(displayOrder).map(id=>describe(requireItem(id))),
    icon(id:string,revision:string){
      const {bundle,install}=requireItem(id);
      if(install.revision!==revision||!bundle?.manifest.icon)throw Error('FILE_NOT_FOUND');
      const instance=requireActive(id);
      return {path:bundle.asset(bundle.manifest.icon).path,verify:()=>requireActive(id,instance)};
    },
    pages(id:string){
      const item=items.get(id),bundle=item?.bundle;
      if(!item)return null;
      return {id,instanceId:item.instanceId??null,home:!!bundle?.manifest.pages?.home,
        name:bundle?.manifest.name??id,translations:Object.fromEntries(
          Object.entries(bundle?.translations??{}).map(([locale,{name}])=>[locale,{name}]))};
    },
    page(id:string,role:PluginPage){
      requireActive(id);
      const bundle=requireItem(id).bundle;
      if(!bundle)throw Error('PLUGIN_LOAD_FAILED');
      return bundle.page(role);
    },
    asset(id:string,path:string){const bundle=requireItem(id).bundle;if(!bundle)throw Error('PLUGIN_LOAD_FAILED');return bundle.asset(path);},
    enabled:(id:string,enabled:boolean)=>serial(id,async()=>{
      const item=requireItem(id);
      if(item.enabled!==enabled)await load({id,version:item.version,source:item.source,enabled,install:item.install},true);
      return describe(requireItem(id));
    }),
    retry:(id:string)=>serial(id,async()=>{
      const {enabled,version,source,install}=requireItem(id);
      await load({id,version,enabled,source,install});
      return describe(requireItem(id));
    }),
  };
}
