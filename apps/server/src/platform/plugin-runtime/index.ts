export {createPluginInstances} from './instances.js';
import {createScript} from '../../infra/script/index.js';
import {inspectScript,type Host} from '../plugins/index.js';
import type {Source,LifecycleHooks,DeletedHook,HostHookContext} from '../session-runtime/extension.js';
import {hookPorts,ports,statePorts} from './ports.js';
import {pluginProvider} from './capabilities.js';

type Registry={
  hasExtension(id:string):boolean;
  extensionInUse(id:string):boolean;
  prepareRegistration(id:string,hooks:{hooks?:LifecycleHooks;deleted?:DeletedHook;source?:Source;participant?:{providerType:'plugin';providerId:string;name:string;version?:string}},replacing:boolean):()=>()=>Promise<void>;
};
export function createPluginRuntime(registry:Registry,installPreset:Host['installPreset']):Host {
  const owned=new Set<string>();
  return {
    installPreset,
    inUse:registry.extensionInUse,
    async inspect(bundle,signal) {
      const {id}=bundle.manifest;
      await inspectScript(bundle,signal);
      if(!owned.has(id)&&registry.hasExtension(id))throw Error('PLUGIN_ID_CONFLICT');
    },
    prepareAttachment(bundle,data,instance){
      const {id,runtime,name}=bundle.manifest;
      const notifications=runtime?.hooks?.filter(key=>key!=='runCompleted'&&key!=='runDeleted');
      const deleted=runtime?.hooks?.includes('runDeleted');
      const completed=runtime?.hooks?.includes('runCompleted');
      const worker=runtime?.variables||runtime?.dynamicContext||runtime?.tools||completed?createScript(bundle.script!):undefined;
      const observer=notifications?.length||deleted?createScript(bundle.script!):undefined;
      const hooks:LifecycleHooks={};
      for(const key of notifications??[]){
        const handle:NonNullable<LifecycleHooks[typeof key]>=(input:{mode:'run'|'execute'},ctx:HostHookContext)=>
          observer!.call({path:['hooks',key],args:[input],signal:ctx.signal,captureError:ctx.captureError,context:{sessionId:ctx.sessionId,world:ctx.world??null,mode:input.mode},
            strictPortArgs:true,ports:hookPorts(data,ctx,input.mode==='execute')});
        Object.assign(hooks,{[key]:handle});
      }
      const register=registry.prepareRegistration(id,{
        ...deleted&&{deleted:(input,signal,access)=>observer!.call({path:['hooks','runDeleted'],args:[input],signal,
          context:{sessionId:input.sessionId,world:access?.world??null},strictPortArgs:true,
          ports:{...ports(data,undefined,true,signal),...statePorts(access?.state,signal,true)}})},
        ...notifications?.length&&{hooks},...(observer||completed)&&{participant:{providerType:'plugin',providerId:id,name,version:bundle.manifest.version}},
        source:pluginProvider(bundle,worker,data,instance)
      },owned.has(id));
      return ()=>{
        const off=register();
        owned.add(id);
        return async()=>{
          const pending=off();
          owned.delete(id);
          await pending;
          await Promise.all([worker?.close(),observer?.close()]);
        };
      };
    },
  };
}
