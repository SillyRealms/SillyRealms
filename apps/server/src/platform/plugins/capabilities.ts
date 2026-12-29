import {z} from 'zod';
import type {CapabilityKey,CapabilitySwitch} from '@sillyrealms/contracts/plugin';
import type {CatalogInfo} from './files.js';

const group=z.strictObject({kind:z.enum(['variables','dynamicContext'])});
const named=z.strictObject({kind:z.enum(['tools','skills','hooks']),name:z.string().min(1)});
const fields={installationRevision:z.uuid(),enabled:z.boolean()};
export const capabilityPatch=z.union([group.extend(fields),named.extend(fields)]);
export const disabledKeys=z.array(z.union([group,named]));

function equal(a:CapabilityKey,b:CapabilityKey){
  return a.kind===b.kind&&(!('name' in a)||'name' in b&&a.name===b.name);
}

function keys(catalog:CatalogInfo):CapabilityKey[]{
  const out:CapabilityKey[]=[];
  if(catalog.variables.length)out.push({kind:'variables'});
  if(catalog.dynamicContext)out.push({kind:'dynamicContext'});
  for(const kind of ['tools','skills'] as const)for(const {name} of catalog[kind])out.push({kind,name});
  for(const name of catalog.hooks)out.push({kind:'hooks',name});
  return out;
}

export function switches(catalog:CatalogInfo,disabled:CapabilityKey[]):CapabilitySwitch[]{
  return keys(catalog).map(key=>({...key,enabled:!disabled.some(item=>equal(item,key))}));
}

// Project against the current declaration. An upgrade cannot resurrect removed preferences.
export function preferences(catalog:CatalogInfo,disabled:CapabilityKey[],change?:CapabilitySwitch){
  const declared=keys(catalog);
  if(change&&!declared.some(key=>equal(change,key)))throw Error('INVALID_REQUEST');
  return declared.filter(key=>change&&equal(change,key)?!change.enabled:disabled.some(item=>equal(item,key)));
}

export function activeCapabilities(info:CatalogInfo,disabled:CapabilityKey[]){
  const on=(key:CapabilityKey)=>!disabled.some(item=>equal(item,key));
  const hooks=info.hooks.filter(name=>on({kind:'hooks',name}));
  return {
    variables:info.variables.length>0&&on({kind:'variables'}),
    dynamicContext:info.dynamicContext&&on({kind:'dynamicContext'}),
    tools:info.tools.filter(t=>on({kind:'tools',name:t.name})),
    skills:info.skills.filter(s=>!s.disableModelInvocation&&on({kind:'skills',name:s.name})).map(s=>s.name),
    hooks,completion:hooks.includes('run.completed'),
  };
}
export type ActiveCapabilities=ReturnType<typeof activeCapabilities>;
