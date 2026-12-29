import type {Hono} from 'hono';
import type {createSessionRuntime} from '../../platform/session-runtime/index.js';
import type {Bindings} from '../binding.js';
import {management,type Access} from '../access.js';
import type {Hub} from '../subscriptions.js';
import {json} from '../request.js';
import {ok} from '../response.js';
import {events} from '../stream.js';
import {z} from 'zod';
const S='/sessions/:id';
import {providerRef,component} from '@sillyrealms/contracts/stage';
const request=providerRef.safeExtend({version:z.string().min(1),components:z.array(component).nonempty()});
export function sessionRoutes(api:Hono,access:Access,server:Pick<ReturnType<typeof createSessionRuntime>,'getSessionRuntime'|'patch'|'requireSession'>,
  hub:Hub,bindings:Bindings){
  api.get(S,async c=>{
    management(c);
    return ok(server.getSessionRuntime(await access.check(c)).describe());
  });
  api.get(S+'/ui',async c=>{
    management(c);
    if(new URL(c.req.url).search)throw Error('INVALID_REQUEST');
    return ok(await server.getSessionRuntime(await access.check(c)).directory(c.req.raw.signal));
  });
  api.patch(S,async c=>{
    management(c);
    return ok(await server.patch(await access.check(c),await json(c)));
  });
  api.get(S+'/events',async c=>{
    const sessionId=server.requireSession(await access.check(c));
    const allowTrace=!c.req.header('X-SR-Binding');
    return events(c.req.raw.signal,(send,end)=>hub.listen(sessionId,notice=>{
      if('provider' in notice)send('session.event',notice);
      else if(notice.control==='session.deleted')end();
      else if(allowTrace)send(notice.control,notice.data);
    }));
  });
  api.post(S+'/ui/components',async c=>{
    management(c);
    const sid=await access.check(c);
    const input=request.parse(await json(c));
    const items=await server.getSessionRuntime(sid).components(input,c.req.raw.signal);
    return ok(items.map(({provider,...row})=>({...row,binding:bindings.issue(sid,provider,row.id)})));
  });
}
