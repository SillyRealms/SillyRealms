export {createPluginInstances} from './instances.js';
import {createScript} from '../../infra/script/index.js';
import {inspectScript,type Host} from '../plugins/index.js';
import type {Attachment,LifecycleHooks,HookInputs,HostHookContext} from '../session-runtime/extension.js';
import {hookPorts,ports,statePorts} from './ports.js';
import {pluginProvider} from './capabilities.js';

type Registry={
  hasExtension(id:string):boolean;
  extensionInUse(id:string):boolean;
  prepareRegistration(id:string,attachment:Attachment,replacing:boolean):()=>()=>Promise<void>;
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
      const notifications=runtime?.hooks?.filter(key=>key!=='runDeleted');
      const deleted=runtime?.hooks?.includes('runDeleted');
      const worker=runtime?.variables||runtime?.dynamicContext||runtime?.tools?createScript(bundle.script!):undefined;
      const observer=notifications?.length||deleted?createScript(bundle.script!):undefined;
      const hooks:LifecycleHooks={};
      for(const key of notifications??[]){
        hooks[key]=(param:HookInputs[typeof key],ctx:HostHookContext)=>
          observer!.call({path:['hooks',key],args:[param],signal:ctx.signal,captureError:ctx.captureError,
            context:{sessionId:ctx.sessionId,world:ctx.world??null,execution:ctx.execution},
            strictPortArgs:true,ports:hookPorts(data,ctx)});
      }
      const register=registry.prepareRegistration(id,{
        instanceId:instance,
        ...deleted&&{deleted:(param,signal,access)=>observer!.call({path:['hooks','runDeleted'],args:[param],signal,
          context:{sessionId:param.sessionId,world:access?.world??null},strictPortArgs:true,
          ports:{...ports(data,undefined,true,signal),...statePorts(access?.state,signal,false)}})},
        ...notifications?.length&&{hooks},...observer&&{participant:{providerType:'plugin',providerId:id,name,version:bundle.manifest.version}},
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
