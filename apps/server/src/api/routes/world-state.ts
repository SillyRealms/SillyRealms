import type {Hono} from 'hono';
import type {createState} from '../../world/state/index.js';
import type {Access} from '../access.js';
import {sessionStateOps} from '../binding.js';
import {id,json} from '../request.js';
import {ok} from '../response.js';

export function stateRoutes(api:Hono,access:Access,state:ReturnType<typeof createState>){
  api.post('/worlds/:id/state/query',async c=>ok(state.query({worldId:id(c)},await json(c))));
  api.post('/worlds/:id/state/update',async c=>ok(state.update({worldId:id(c)},await json(c))));
  for(const op of sessionStateOps){
    api.post('/sessions/:id/world/state/'+op,async c=>{
      const request=await json(c);
      return ok(state[op](await access.check(c),request));
    });
  }
}
