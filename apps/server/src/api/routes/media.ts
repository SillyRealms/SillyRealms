import type {Hono} from 'hono';
import type {media} from '../../platform/media/index.js';
import type {Bindings} from '../binding.js';
import type {Access} from '../access.js';
import {id,json} from '../request.js';
import {ok} from '../response.js';

export function mediaRoutes(api:Hono,access:Access,bindings:Bindings,service:ReturnType<typeof media>){
  api.get('/api-model-configs/:id/parameters',c=>{
    if(c.req.query('operation')!=='tts')throw Error('INVALID_OPERATION');
    return ok(service.describe(id(c)));
  });
  for(const op of ['tts','image'] as const)api.post('/capabilities/'+op,async c=>{
    const caller=bindings.read(c);
    await access.check(c,caller.sessionId);
    return ok(await service.invoke(op,caller,await json(c),c.req.raw.signal,()=>bindings.read(c)));
  });
}
