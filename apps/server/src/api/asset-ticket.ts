import {createHmac,randomBytes,timingSafeEqual} from 'node:crypto';
import type {Selection} from '../platform/assets/index.js';
import type {SessionBinding} from './binding.js';

export const resolved='/assets/resolved/';
export function assetTickets(){
  const key=randomBytes(32);
  const sign=(raw:string)=>createHmac('sha256',key).update(raw).digest('base64url');
  return {
    issue:(caller:SessionBinding)=>(selection:Selection)=>{
      const raw=Buffer.from(JSON.stringify({caller,selection})).toString('base64url');
      return resolved+raw+'.'+sign(raw);
    },
    read(url:string):{caller:SessionBinding;selection:Selection}{
      if(!url.startsWith(resolved))throw Error('ASSET_ACCESS_DENIED');
      const [raw,tag,extra]=url.slice(resolved.length).split('.');
      if(!raw||!tag||extra!==undefined||Buffer.byteLength(tag)!==43||!timingSafeEqual(Buffer.from(tag),Buffer.from(sign(raw))))
        throw Error('ASSET_ACCESS_DENIED');
      return JSON.parse(Buffer.from(raw,'base64url').toString());
    },
  };
}
