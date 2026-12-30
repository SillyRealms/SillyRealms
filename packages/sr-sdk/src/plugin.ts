import {useMemo} from 'react';
import type {PluginDataAPI} from '@sillyrealms/contracts/plugin';
import {useOwner} from './runtime.js';
import {useInvoke} from './invoke.js';

export function useSRPlugin(){
  const invoke=useInvoke();
  if(useOwner().providerType!=='plugin')throw Error('PLUGIN_REQUIRED');
  return useMemo<{pluginData:PluginDataAPI}>(()=>({pluginData:{
    get:a=>invoke('plugin.get',a),list:a=>invoke('plugin.list',a),
    set:a=>invoke('plugin.set',a),delete:a=>invoke('plugin.delete',a),
  }}),[invoke]);
}
