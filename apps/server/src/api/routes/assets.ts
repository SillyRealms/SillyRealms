import {isDeepStrictEqual} from 'node:util';
import type {Hono} from 'hono';
import {assetQuery,assetRead} from '@sillyrealms/contracts/assets';
import {worldProviderId} from '@sillyrealms/contracts/plugin';
import type {AssetService} from '../../platform/assets/index.js';
import {parseAssetRequestPath} from '../../infra/files/package-path.js';
import {fileResponse} from '../../infra/files/response.js';
import type {Binding,Bindings} from '../binding.js';
import type {Access} from '../access.js';
import {assetTickets,resolved} from '../asset-ticket.js';
import {id,json} from '../request.js';
import {ok} from '../response.js';

function resource(path:string){
  try{return parseAssetRequestPath(path);}catch{throw Error('INVALID_ASSET_PATH');}
}
export function assetRoutes(api:Hono,access:Access,bindings:Bindings,assets:AssetService){
  const tickets=assetTickets();
  const check=(caller:Binding)=>bindings.verify(caller,caller.ownerKind==='world'?worldProviderId:caller.ownerId);
  api.post('/sessions/:id/assets/get',async c=>{
    const caller=bindings.read(c,await access.check(c));
    const result=await assets.get(caller,assetQuery.parse(await json(c)),tickets.issue(caller),c.req.raw.signal);
    check(caller);
    return ok(result);
  });
  api.post('/sessions/:id/assets/read',async c=>{
    const caller=bindings.read(c,await access.check(c));
    const input=assetRead.parse(await json(c));
    const ticket=input.url?tickets.read(input.url):undefined;
    if(ticket&&!isDeepStrictEqual(ticket.caller,caller))throw Error('INVALID_BINDING');
    const result=await assets.read(caller,input,ticket?.selection);
    // Stream exactly the verified length. A caller cannot bypass the whole-file limit with Range.
    const request=new Request(c.req.url,{signal:c.req.raw.signal});
    return fileResponse(request,result.file,undefined,stat=>{
      check(caller);
      result.verify(stat);
      if(stat.size>100_000_000)throw Error('ASSET_TOO_LARGE');
    });
  });
  api.get(resolved+':ticket',async c=>{
    const {caller,selection}=tickets.read(resolved+id(c,'ticket'));
    await access.check(c,caller.sessionId);
    check(caller);
    const result=await assets.read(caller,{source:selection.source,uri:selection.path},selection);
    return fileResponse(c.req.raw,result.file,undefined,stat=>{check(caller);result.verify(stat);});
  });
  api.get('/assets/*',async c=>{
    const v=resource(new URL(c.req.url).pathname);
    const file=await assets.display({ownerId:v.id,ownerKind:v.type==='plugins'?'plugin':'world'},v.path);
    return fileResponse(c.req.raw,file.path,undefined,file.verify);
  });
  api.post('/assets/*',async c=>{
    const caller=bindings.read(c);
    await access.check(c,caller.sessionId);
    const v=resource(new URL(c.req.url).pathname);
    if(v.id!==caller.ownerId||v.type!==caller.ownerKind+'s'||!c.req.raw.body)throw Error('INVALID_BINDING');
    const result=await assets.write(caller,v.path,c.req.raw.body,c.req.raw.signal,()=>check(caller),tickets.issue(caller));
    return ok(result,result.created?201:200);
  });
}
