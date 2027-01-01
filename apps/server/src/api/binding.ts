import {randomBytes,createHmac,timingSafeEqual} from 'node:crypto';
import type {Context,MiddlewareHandler} from 'hono';
import {routePath} from 'hono/route';
import {z} from 'zod';
import type {ProviderRef} from '@sillyrealms/contracts/plugin';

const id=z.string().min(1);
const identity=z.discriminatedUnion('kind',[
  z.strictObject({kind:z.literal('session'),providerType:z.enum(['world','plugin']),providerId:id,instance:id,sessionId:id,componentId:id}),
  z.strictObject({kind:z.literal('settings'),providerType:z.literal('plugin'),providerId:id,instance:id}),
]);
export type Binding=Readonly<z.infer<typeof identity>>;
export type SessionBinding=Extract<Binding,{kind:'session'}>;
export type SettingsBinding=Extract<Binding,{kind:'settings'}>;

export const pluginPath='/plugins/:publisher/:name';
export const dataOps=['get','list','set','delete'] as const;
export const sessionStateOps=['query','update','latestRunSnapshot','previousRunSnapshot'] as const;
export const settingsRunOps=['get','query'] as const;
const settingsRoutes=new Set([
  ...dataOps.map(op=>'POST '+pluginPath+'/data/'+op),
  ...settingsRunOps.map(op=>'POST '+pluginPath+'/run-data/'+op),
]);
const thread='/sessions/:id/threads/:threadId',runs=thread+'/runs';
const sessionRoutes=new Set([
  'GET /sessions/:id/events','POST /agent/execute','POST /agent/complete',
  ...sessionStateOps.map(op=>'POST /sessions/:id/world/state/'+op),
  'GET /sessions/:id/threads','POST /sessions/:id/threads','GET '+thread,'DELETE '+thread,'GET '+thread+'/usage',
  'GET '+runs,'POST '+runs,'GET '+runs+'/:runId','POST '+runs+'/:runId/stop','DELETE '+runs+'/tail',
  'POST '+runs+'/data/query',...['get','set','delete'].map(op=>'POST '+runs+'/:runId/data/'+op),
  ...dataOps.map(op=>'POST '+pluginPath+'/data/'+op),
  'GET /api-model-configs','GET /api-model-configs/:id/parameters',
  'POST /capabilities/tts','POST /capabilities/image',
  'POST /sessions/:id/assets/get','POST /sessions/:id/assets/read','POST /assets/*',
]);

export function bindings(pluginInstance:(id:string)=>string,worldInstance:(sid:string,id:string)=>string){
  const secret=randomBytes(32);
  const tag=(value:string)=>createHmac('sha256',secret).update(value).digest('base64url');
  const requests=new WeakMap<Context,Binding>();
  function sign(binding:Binding){
    const raw=Buffer.from(JSON.stringify(identity.parse(binding))).toString('base64url');
    return raw+'.'+tag(raw);
  }
  function verify(binding:Binding){
    const {providerId,instance}=binding;
    let current:string;
    try{current=binding.providerType==='plugin'?pluginInstance(providerId):worldInstance(binding.sessionId,providerId);}
    catch(error){
      if(error instanceof Error&&['PLUGIN_INACTIVE','PLUGIN_NOT_FOUND','WORLD_NOT_FOUND','SESSION_NOT_FOUND'].includes(error.message))throw Error('STALE_BINDING');
      throw error;
    }
    if(current!==instance)throw Error('STALE_BINDING');
  }
  function decode(header:string){
    const [raw,signature,...extra]=header.split('.');
    if(!raw||!signature||extra.length||Buffer.byteLength(signature)!==43||
       !timingSafeEqual(Buffer.from(tag(raw)),Buffer.from(signature)))throw Error('INVALID_BINDING');
    const result=identity.safeParse(JSON.parse(Buffer.from(raw,'base64url').toString()));
    if(!result.success)throw Error('INVALID_BINDING');
    return Object.freeze(result.data);
  }
  // Match the registered route, never a URL prefix supplied by a component.
  const guard:MiddlewareHandler=async(c,next)=>{
    const header=c.req.header('X-SR-Binding');
    if(header!==undefined){
      const binding=decode(header);
      const routes=binding.kind==='settings'?settingsRoutes:sessionRoutes;
      const path=routePath(c,-1);
      if(!path?.startsWith('/api/v1/')||!routes.has(c.req.method+' '+path.slice('/api/v1'.length)))throw Error('SESSION_FORBIDDEN');
      verify(binding);
      requests.set(c,binding);
    }
    await next();
  };
  function current(c:Context){
    const binding=requests.get(c);
    if(!binding)throw Error('INVALID_BINDING');
    c.req.raw.signal.throwIfAborted();
    verify(binding);
    return binding;
  }
  return {guard,verify,
    issue(sessionId:string,{providerType,providerId}:ProviderRef,componentId:string){
      const instance=providerType==='plugin'?pluginInstance(providerId):worldInstance(sessionId,providerId);
      return {providerType,providerId,token:sign({kind:'session',providerType,providerId,instance,sessionId,componentId})};
    },
    settings(providerId:string){
      const instanceId=pluginInstance(providerId);
      return {instanceId,binding:{token:sign({kind:'settings',providerType:'plugin',providerId,instance:instanceId})}};
    },
    plugin(c:Context,plugin:string){
      const binding=current(c);
      if(binding.providerType!=='plugin'||binding.providerId!==plugin)throw Error('INVALID_BINDING');
      return binding;
    },
    read(c:Context,sid?:string):SessionBinding{
      const binding=current(c);
      if(binding.kind!=='session'||sid!==undefined&&binding.sessionId!==sid)throw Error('INVALID_BINDING');
      return binding;
    },
  };
}
export type Bindings=ReturnType<typeof bindings>;
