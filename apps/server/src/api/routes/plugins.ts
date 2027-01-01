import type {Hono,Context} from 'hono';
import {z} from 'zod';
import type {createPlugins} from '../../platform/plugins/index.js';
import {management,type Access} from '../access.js';
import {pluginPath as path,dataOps,settingsRunOps,type Bindings} from '../binding.js';
import {id,json,upload,dataKey,dataPage,dataQuery} from '../request.js';
import {events,requestFlow,type Track} from '../stream.js';
import {fileResponse} from '../../infra/files/response.js';
import {ok} from '../response.js';
import type {Threads} from '../../platform/threads/index.js';
const target=z.strictObject({sessionId:z.string().min(1),threadId:z.string().min(1).default('main')});
const getData=target.extend({...dataKey.shape,runId:z.string().min(1)});
const queryData=target.extend(dataPage.shape);
const key=(c:Context)=>id(c,'publisher')+'/'+id(c,'name');
export function pluginRoutes(api:Hono,access:Access,bindings:Bindings,plugins:Pick<ReturnType<typeof createPlugins>,
  'check'|'retryAt'|'inspect'|'cancel'|'confirm'|'uninstall'|'observe'|'list'|'data'|'enabled'|'retry'|'page'|'navigation'|'pin'|'icon'|'pages'>,track:Track,threads:Pick<Threads,'queryRunData'|'runData'>){
  api.get('/plugins',()=>ok({items:plugins.list(),retryAt:plugins.retryAt()}));
  api.post('/plugins/updates/check',async c=>{
    management(c);
    if(new URL(c.req.url).search)throw Error('INVALID_REQUEST');
    z.strictObject({}).parse(await json(c,1024));
    return ok(await plugins.check());
  });
  api.get('/plugins/updates',c=>events(c.req.raw.signal,send=>plugins.observe(info=>send('updates',info))));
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
  api.get('/plugins/navigation',c=>{
    management(c);
    return ok(plugins.navigation());
  });
  api.get(path+'/icon',c=>{
    management(c);
    const file=plugins.icon(key(c),z.uuid().parse(c.req.query('revision')));
    return fileResponse(c.req.raw,file.path,undefined,file.verify);
  });
  api.patch(path+'/pinned',async c=>{
    management(c);
    const input=z.strictObject({installationRevision:z.uuid(),pinned:z.boolean()}).parse(await json(c,4096));
    await plugins.pin(key(c),input.installationRevision,input.pinned);
    return ok({});
  });
  api.get(path+'/pages',c=>{
    management(c);
    return ok({item:plugins.pages(key(c))});
  });
  api.get(path+'/pages/:page',c=>{
    management(c);
    const plugin=key(c);
    return ok({...plugins.page(plugin,z.enum(['home','settings']).parse(id(c,'page'))),...bindings.settings(plugin)});
  });
  for(const op of settingsRunOps)api.post(path+'/run-data/'+op,async c=>{
    const plugin=key(c);
    const body=await json(c);
    const input=op==='get'?getData.parse(body):queryData.parse(body);
    const {sessionId,threadId}=input;
    const owner=await access.settings(c,plugin,sessionId);
    bindings.verify(owner);
    const namespace='plugin/'+owner.providerId;
    if('runId' in input)return ok(threads.runData({sessionId,threadId},input.runId,namespace).get(input.key));
    return ok(threads.queryRunData({sessionId,threadId},namespace,dataQuery(input)));
  });
  api.post(path+'/retry',async c=>{management(c);return ok(await plugins.retry(key(c)));});
  api.patch(path+'/enabled',async c=>{
    management(c);
    return ok(await plugins.enabled(key(c),z.strictObject({enabled:z.boolean()}).parse(await json(c)).enabled));
  });
  for(const op of dataOps)api.post(path+'/data/'+op,async c=>{
    const plugin=key(c),session=c.req.query('sessionId');
    let instance:string|undefined;
    if(session!==undefined||c.req.raw.headers.has('x-sr-binding')){
      const binding=bindings.plugin(c,plugin);
      if(binding.kind==='session'){
        await access.check(c,session??binding.sessionId);
      }else if(session!==undefined)throw Error('INVALID_BINDING');
      instance=binding.instance;
    }
    async function input<T>(){
      const value=await json<T>(c);
      if(instance)bindings.plugin(c,plugin);
      return value;
    }
    const db=plugins.data(plugin,instance);
    switch(op){
      case 'get':return ok(await db.get(await input()));
      case 'list':return ok(await db.list(await input()));
      case 'set':return ok(await db.set(await input()));
      case 'delete':return ok(await db.delete(await input()));
    }
  });
}
