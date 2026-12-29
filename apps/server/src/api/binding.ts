import {randomBytes,createHmac} from 'node:crypto';
import type {ProviderRef} from '@sillyrealms/contracts/plugin';
import type {Context} from 'hono';

export type Owner={providerType:'world'|'plugin';providerId:string;instance?:string};
export type Binding=Owner & {sessionId:string;componentId:string};
export function bindings(resolve:(sid:string,provider:ProviderRef)=>Owner){
  const secret=randomBytes(32);
  const tag=(value:string)=>createHmac('sha256',secret).update(value).digest('base64url');
  function verify(binding:Binding){
    const current=resolve(binding.sessionId,binding);
    if(current.providerType!==binding.providerType||current.providerId!==binding.providerId||current.instance!==binding.instance)
      throw Error('STALE_BINDING');
  }
  return {verify,issue(sessionId:string,provider:ProviderRef,componentId:string){
    const owner=resolve(sessionId,provider);
    const payload=Buffer.from(JSON.stringify({...owner,sessionId,componentId})).toString('base64url');
    return {providerType:owner.providerType,providerId:owner.providerId,token:payload+'.'+tag(payload)};
  },read(c:Context,sid?:string):Binding{
    const [raw,signature,...extra]=(c.req.header('x-sr-binding')??'').split('.');
    if(!raw||extra.length||tag(raw)!==signature)throw Error('INVALID_BINDING');
    const caller=JSON.parse(Buffer.from(raw,'base64url').toString());
    if(sid!==undefined&&caller.sessionId!==sid)throw Error('INVALID_BINDING');
    verify(caller);
    return caller;
  }};
}
export type Bindings=ReturnType<typeof bindings>;
