import {join,dirname} from 'node:path';
import {createUpdates} from '../platform/app-update/index.js';
import {updateRoutes} from '../api/routes/app-update.js';
import {snapshot,trackReplacement} from './upgrade.js';
import {migrations} from './migrations.js';
import {createTrace} from '../platform/trace/index.js';
import {traceRoutes} from '../api/routes/traces.js';
import type {Launch,Running} from './index.js';
import {lifecycle} from './close.js';
import {openWorkspace} from './initialize-resources.js';
import {cleanAbandonedAssetBatches} from '../infra/files/staging.js';
import {assets} from '../infra/files/assets.js';
import {createModels} from '../platform/models/index.js';
import {createPresets} from '../platform/agent-definitions/index.js';
import {createSettings} from '../platform/settings/index.js';
import {createThreads} from '../platform/threads/index.js';
import {createSessions} from '../platform/sessions/index.js';
import {createSessionRuntime} from '../platform/session-runtime/index.js';
import {createPlugins} from '../platform/plugins/index.js';
import {createPluginRuntime,createPluginInstances} from '../platform/plugin-runtime/index.js';
import {appearance,languageNames} from '../platform/appearance/index.js';
import {media} from '../platform/media/index.js';
import {createWorldStore} from '../world/store/index.js';
import {createWorldSessions} from '../world/sessions/index.js';
import {createWorldRead} from '../world/read/index.js';
import {createState,stateNotifications} from '../world/state/index.js';
import {createWorldProvider} from '../world/capabilities/index.js';
import {app} from '../api/app.js';
import {access} from '../api/access.js';
import {bindings} from '../api/binding.js';
import {subscriptions} from '../api/subscriptions.js';
import {reject} from '../api/response.js';
import {sessionRoutes} from '../api/routes/session-ui.js';
import {agentRoutes} from '../api/routes/agent.js';
import {threadRoutes} from '../api/routes/threads.js';
import {stateRoutes} from '../api/routes/world-state.js';
import {saveRoutes,worldRoutes} from '../api/routes/worlds.js';
import {modelRoutes,presetRoutes,settingsRoutes} from '../api/routes/preferences.js';
import {pluginRoutes} from '../api/routes/plugins.js';
import {appearanceRoutes} from '../api/routes/appearance.js';
import {assetRoutes} from '../api/routes/assets.js';
import {assetService} from '../platform/assets/index.js';
import {mediaRoutes} from '../api/routes/media.js';

type Adapters=Pick<Parameters<typeof createModels>[1],'registry'|'mediaFetch'>&{assetRoot?:string};
export async function compose(options:Launch,adapters:Adapters={}):Promise<Running>{
  const {dataRoot:root,progress,webOrigin,stageOrigin,credentials}=options;
  const {api,build}=app(webOrigin,stageOrigin);
  const life=lifecycle();
  try {
    const workspace=await openWorkspace(root,progress,adapters.assetRoot);
    const {db,standard,preinstalled,tasks}=workspace;
    life.own(db.close);
    await cleanAbandonedAssetBatches(root);
    const sessions=createSessions(db);
    const threads=createThreads(db);
    threads.host.recover();
    const hub=subscriptions();
    const trace=createTrace(root,hub.trace);
    life.own(trace.close);
    const store=createWorldStore(db);
    const read=createWorldRead(store,root);
    let settings:ReturnType<typeof createSettings>;
    let plugins:ReturnType<typeof createPlugins>;
    const models=createModels(db,{root,vault:credentials,...adapters,readProxyUrl:()=>settings.get().proxyUrl,
      referenced:id=>sessions.usesModel(id)||settings.get().defaultApiModelConfigId===id,
      references:id=>({defaultId:settings.get().defaultApiModelConfigId,sessions:sessions.modelReferences(id)}),
      clearReferences:id=>{settings.clearDefaultModel(id);sessions.clearModel(id);},
      sessionChanged:sessionId=>hub.publish('session.configuration.updated',{sessionId}),
      setDefaultModelIfEmpty:id=>settings.setDefaultModelIfEmpty(id)});
    const worldProvider=createWorldProvider(store,standard.instructions);
    const presets=createPresets(db,{standard,defaultId:()=>settings.get().defaultAgentId,referenceCount:sessions.countByAgentId,
      packageAgent:(id,localId)=>plugins.packageAgent(id,localId)});
    settings=createSettings(db,{requireText:models.requireText,requireAvailable:presets.requireAvailable});
    const state=createState(store,stateNotifications(store,hub.deliver),threads);
    const runtime=createSessionRuntime({world:{...read,state,provide:args=>worldProvider({...args,languageName:languageNames[settings.get().locale]})},
      pluginStatus:id=>plugins.status(id),displayOrder:(a,b)=>plugins.displayOrder(a,b),uiFailures:registered=>plugins.uiFailures(registered),capture:trace.start,sessions,threads,
      publish:hub.publish,publishProvider:hub.publishProvider,resolve(id,report){
        const {source,revision,definition}=presets.lookup(id);
        report?.([{id,source,revision}]);
        return definition;
      },requireAvailable:presets.requireAvailable,
      requireText:models.requireText,bindText:models.bindText,defaultModel:()=>models.existingModelId(settings.get().defaultApiModelConfigId)},createPluginInstances);
    const host=createPluginRuntime(runtime,presets.install);
    plugins=createPlugins(db,root,host,{changed:hub.pluginsChanged,preset:presets.impact,
      preinstalled,onManual:id=>tasks.finish('plugins',id)});
    life.own(plugins.close);
    db.transaction(()=>{presets.ensure();settings.ensure({defaultAgentId:standard.id});});
    life.own(life.finish);
    life.own(runtime.close);
    const {library,saves}=createWorldSessions(store,root,{sessions,threads,defaults:settings.get,
      requireAvailable:presets.requireAvailable,
      existingModelId:models.existingModelId,publish:hub.publish,worldChanged:hub.worldChanged},undefined,id=>tasks.finish('worlds',id));
    await library.initializeFiles();
    const styles=appearance(root,workspace.themes);
    progress?.('plugins');
    await plugins.start();
    await workspace.install(plugins.preinstall,library);

    const identity=bindings((sid,provider)=>{
      const {providerType,providerId}=provider;
      if(providerType==='plugin')return {providerType,providerId,instance:plugins.requireActive(providerId)};
      if(read.binding(sid)?.worldId!==providerId)throw Error('INVALID_BINDING');
      return {providerType,providerId,instance:String(read.revision(providerId))};
    });
    const scope=access(options.canAccessSession,identity);
    const resources=assets(root,async(owner,path)=>owner.providerType==='world'?library.asset(owner.providerId,path):plugins.asset(owner.providerId,path));
    modelRoutes(api,models,scope,saves.worldNames);
    settingsRoutes(api,settings);
    presetRoutes(api,presets);
    saveRoutes(api,scope,saves,runtime.info);
    worldRoutes(api,scope,library,saves.candidates,read.components);
    sessionRoutes(api,scope,runtime,hub,identity);
    stateRoutes(api,scope,state);
    threadRoutes(api,scope,runtime,threads,identity,(refs,sid)=>{
      const {locale}=settings.get();
      return refs.map(ref=>{
        if(ref.providerType==='world')return {...ref,name:read.display(sid)?.name??ref.providerId};
        const plugin=plugins.extension(ref.providerId);
        return {...ref,name:plugin?.translations?.[locale]?.name??plugin?.title??ref.providerId};
      });
    });
    traceRoutes(api,scope,trace,sessions.get);
    agentRoutes(api,scope,runtime,threads,hub,life.track,identity,id=>plugins.identity(id));
    pluginRoutes(api,scope,identity,plugins,life.track);
    appearanceRoutes(api,styles);
    assetRoutes(api,scope,identity,assetService(resources,sid=>{
      const id=read.binding(sid)?.worldId;
      return id?{...library.assetSource(id),uiVersion:String(read.revision(id))}:null;
    },plugins.assetSources));
    mediaRoutes(api,scope,identity,media(models.operations,resources,hub.publishProvider,life.signal));
    let writes=0;
    const original=options.update;
    const update=original?.build.publicKey&&original.install&&original.build.platform!=='web'?
      await trackReplacement(root,original.build,original.install):original;
    const updates=update&&createUpdates({host:update,signal:life.signal,schema:migrations.current,
      path:join(dirname(root),update.build.platform==='android-arm64'?'sr-update.apk':'sr-update.bin'),busy:()=>writes>0||runtime.busy(),
      backup:()=>snapshot(root,db.backup)});
    if(updates){
      updateRoutes(api,updates,webOrigin);
      life.own(updates.close);
    }
    const server=build();
    return {ready:()=>{plugins.ready(life.signal);updates?.ready();},async fetch(request){
      if(life.signal.aborted)return reject(Error('SHUTDOWN'));
      const signal=AbortSignal.any([life.signal,request.signal]);
      const mutation=!['GET','HEAD','OPTIONS'].includes(request.method)&&
        !new URL(request.url).pathname.startsWith('/api/v1/app-update/');
      if(mutation&&updates?.locked())return reject(Error('UPDATE_BUSY'));
      if(mutation)writes++;
      try{return await life.track(Promise.resolve(server.fetch(new Request(request,{signal}))));}
      finally{if(mutation)writes--;}
    },close:life.close};
  }catch(error){await life.close();throw error;}
}
