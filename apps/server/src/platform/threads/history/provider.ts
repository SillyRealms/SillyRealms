import {isProviderRef,type ProviderRef} from '@sillyrealms/contracts/plugin';

export function encodeRole(ref:ProviderRef){
  if(!isProviderRef(ref))throw Error('INVALID_PROVIDER');
  return ref.providerType+':'+ref.providerId;
}
export function decodeRole(role:string):ProviderRef{
  const i=role.indexOf(':');
  const ref={providerType:role.slice(0,i),providerId:role.slice(i+1)};
  if(i<1||!isProviderRef(ref))throw Error('INVALID_PROVIDER');
  return ref;
}
