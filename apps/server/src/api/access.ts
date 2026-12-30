import type {Context} from 'hono';
import {id} from './request.js';
export function management(c:Context){
  if(c.req.raw.headers.has('x-sr-binding'))throw Error('SESSION_FORBIDDEN');
}
export type Policy=(sessionId:string,request:Request)=>Promise<boolean>;
export function access(allowed?:Policy,bindings?:import('./binding.js').Bindings){
  async function target(c:Context,sid:string){
    if(allowed&&!await allowed(sid,c.req.raw))throw Error('SESSION_FORBIDDEN');
    c.req.raw.signal.throwIfAborted();
  }
  async function check(c:Context,sid=id(c)){
    await target(c,sid);
    if(c.req.raw.headers.has('x-sr-binding'))bindings?.read(c,sid);
    return sid;
  }
  async function scope(c:Context,ids:()=>readonly string[]){
    if(!allowed)return;
    const visible=new Set<string>();
    for(const key of ids())if(await allowed(key,c.req.raw))visible.add(key);
    return visible;
  }
  async function settings(c:Context,plugin:string,sid:string){
    const binding=bindings?.plugin(c,plugin);
    if(binding?.kind!=='settings')throw Error('INVALID_BINDING');
    await target(c,sid);
    return binding;
  }
  return {check,scope,settings};
}
export type Access=ReturnType<typeof access>;
export function origin(raw:string){
  const value=new URL(raw);
  if(value.origin!==raw||!['http:','https:'].includes(value.protocol))throw Error('INVALID_ORIGIN');
  return raw;
}
