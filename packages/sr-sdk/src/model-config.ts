import {useMemo} from 'react';
import type {ModelConfigAPI} from './types.js';
import {useInvoke} from './invoke.js';

export function useSRModelConfigAPI(){
  const invoke=useInvoke();
  return useMemo<ModelConfigAPI>(()=>({
    list:({signal:request,...q}={})=>invoke('models.list',q,request?{signal:request}:{}),
    describe:({signal:request,...q})=>invoke('models.describe',q,request?{signal:request}:{}),
  }),[invoke]);
}
