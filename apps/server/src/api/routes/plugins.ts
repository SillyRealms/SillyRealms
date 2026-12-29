import type {Hono,Context} from 'hono';
import {z} from 'zod';
import type {createPlugins} from '../../platform/plugins/index.js';
import {management,type Access} from '../access.js';
import type {Bindings} from '../binding.js';
import {id,json,upload} from '../request.js';
import {events,requestFlow,type Track} from '../stream.js';
import {ok} from '../response.js';
const path='/plugins/:publisher/:name';
const key=(c:Context)=>id(c,'publisher')+'/'+id(c,'name');
export function pluginRoutes(api:Hono,access:Access,bindings:Bindings,plugins:Pick<ReturnType<typeof createPlugins>,
  'inspect'|'cancel'|'confirm'|'uninstall'|'observe'|'capability'|'list'|'data'|'enabled'|'retry'|'setting'>,track:Track){
  api.get('/plugins',()=>ok({items:plugins.list()}));
  api.get('/plugins/updates',c=>events(c.req.raw.signal,send=>plugins.observe(info=>send('updates',info))));
  api.patch(path+'/capabilities',async c=>{
    management(c);
    return ok(await plugins.capability(key(c),await json(c,4096)));
  });
  async function inspect(c:Context,target?:string){
    management(c);
    const type=c.req.header('content-type')?.split(';')[0];
    if(type==='application/json'){
      const input=await json(c,4096);
      if(target)z.strictObject({}).parse(input);
      const url=target?undefined:z.strictObject({url:z.string()}).parse(input).url;
      return requestFlow(track,c,(signal,send)=>plugins.inspect(url,signal,target,
        (phase,bytes)=>send('progress',{phase,bytes})));
    }
    if(!type||!['application/zip','application/octet-stream','multipart/form-data'].includes(type))throw Error('INVALID_CONTENT_TYPE');
    return ok(await plugins.inspect(async()=>(await upload(c,65*1024*1024)).bytes,c.req.raw.signal,target));
  }
  api.post('/plugins/inspect',c=>inspect(c));
  api.post(path+'/inspect',c=>inspect(c,key(c)));
  api.delete('/plugins/inspect/:installId',async c=>{
    management(c);
    await plugins.cancel(id(c,'installId'));
    return ok({});
  });
  api.post('/plugins/install',async c=>{
    management(c);
    const {installId}=z.strictObject({installId:z.string().uuid()}).parse(await json(c,4096));
    return ok({item:await plugins.confirm(installId,c.req.raw.signal)},201);
  });
  api.post(path+'/uninstall',async c=>{
    management(c);
    const input=z.strictObject({installationRevision:z.string().uuid(),deleteData:z.boolean()}).parse(await json(c));
    await plugins.uninstall(key(c),input.installationRevision,input.deleteData);
    return ok({});
  });
  api.get(path+'/setting',c=>ok(plugins.setting(key(c))));
  api.post(path+'/retry',async c=>{management(c);return ok(await plugins.retry(key(c)));});
  api.patch(path+'/enabled',async c=>{
    management(c);
    return ok(await plugins.enabled(key(c),z.strictObject({enabled:z.boolean()}).parse(await json(c)).enabled));
  });
  for(const op of ['get','set','list','delete'] as const)api.post(path+'/data/'+op,async c=>{
    const plugin=key(c);
    const session=c.req.query('sessionId');
    let instance:string|undefined;
    if(session!==undefined||c.req.header('x-sr-binding')){
      const binding=bindings.read(c,session);
      await access.check(c,binding.sessionId);
      if(binding.providerType!=='plugin'||binding.providerId!==plugin)throw Error('INVALID_BINDING');
      instance=binding.instance;
    }
    const db=plugins.data(plugin,instance);
    switch(op){
      case 'get':return ok(await db.get(await json(c)));
      case 'list':return ok(await db.list(await json(c)));
      case 'set':return ok(await db.set(await json(c)));
      case 'delete':return ok(await db.delete(await json(c)));
    }
  });
}
