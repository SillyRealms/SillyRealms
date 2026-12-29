import {createHash} from 'node:crypto';
import type {ToolRef} from '../definition.js';

// Platform tools keep their declared names. Only plugin tools need a namespace.
export function modelName(ref:ToolRef){
  const {name}=ref;
  if('builtin' in ref||ref.providerType!=='plugin')return name;
  const provider=ref.providerId;
  const plain=name+'_'+provider.replace('/','_');
  const pair=/^[a-z0-9-]+\/[a-z0-9-]+$/.test(provider);
  if(plain.length<=64&&/^[A-Za-z][A-Za-z0-9_]*$/.test(name)&&
    pair&&!plain.includes('__sr_'))return plain;
  const tag=createHash('sha256').update(JSON.stringify([ref.providerType,provider,name])).digest('hex').slice(0,24);
  return (name.replace(/[^a-zA-Z0-9_-]/g,'_').slice(0,35)||'tool')+'__sr_'+tag;
}
