import type {Hono,Context} from 'hono';
import {z} from 'zod';
import type {createUpdates} from '../../platform/app-update/index.js';
import {management} from '../access.js';
import {json} from '../request.js';
import {ok} from '../response.js';

export function updateRoutes(api:Hono,updates:ReturnType<typeof createUpdates>,origin:string){
  const base='/app-update';
  async function body(c:Context){
    management(c);
    if(c.req.header('origin')!==origin)throw Error('ORIGIN_DENIED');
    return json(c,1024);
  }
  api.get(base,async c=>{
    management(c);
    return ok(await updates.read(c.req.query('wait')==='1'));
  });
  api.post(base+'/check',async c=>{
    z.strictObject({}).parse(await body(c));
    return ok(await updates.check());
  });
  if(!updates.installable)return;
  api.post(base+'/upgrade',async c=>{
    const {candidate,requestId,open}=z.strictObject({candidate:z.string().min(1),requestId:z.uuid(),open:z.boolean().optional()}).parse(await body(c));
    return ok(updates.upgrade(candidate,requestId,open));
  });
  api.post(base+'/cancel',async c=>{
    const {task}=z.strictObject({task:z.uuid()}).parse(await body(c));
    return ok(await updates.cancel(task));
  });
}
