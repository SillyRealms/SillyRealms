import type {ReactNode} from 'react';
import {useRuntime,useOwner} from './runtime.js';

export function Component({component,props,fallback}:{component:string;props?:Record<string,unknown>;fallback?:ReactNode}){
  const runtime=useRuntime(),owner=useOwner();
  if(owner.providerType==='platform')return fallback;
  return runtime.mount?.({providerType:owner.providerType,providerId:owner.providerId,id:component,props,fallback})??fallback;
}
