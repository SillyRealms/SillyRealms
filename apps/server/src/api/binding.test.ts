import {Hono} from 'hono';
import {it,expect} from 'vitest';
import {bindings,pluginPath} from './binding.js';
import {reject} from './response.js';

it('denies undeclared handlers before dispatch and distinguishes session and settings bindings',async()=>{
  const app=new Hono(),api=new Hono();
  let handled=0;
  const keys=bindings(()=> 'current',()=> 'revision');
  api.use('*',keys.guard);
  for(const suffix of ['/data/get','/data/get/detail','/data/future','/run-data/query','/run-data/query-extra']){
    api.post(pluginPath+suffix,c=>{handled++;return c.text('ok');});
  }
  app.route('/api/v1',api);
  app.onError(error=>reject(error));
  const plugin={providerType:'plugin' as const,providerId:'demo/test'};
  const session=keys.issue('s',plugin,'scene').token,settings=keys.settings(plugin.providerId).binding.token;
  const request=async(path:string,token?:string)=>(await app.request('/api/v1/plugins/demo/test/'+path,{
    method:'POST',headers:token===undefined?{}:{'X-SR-Binding':token},
  })).status;
  for(const token of [session,settings]){
    for(const path of ['data/get/detail','data/future','run-data/query-extra'])expect(await request(path,token)).toBe(403);
  }
  expect(await request('run-data/query',session)).toBe(403);
  expect(await request('data/get','')).toBe(403);
  expect(handled).toBe(0);
  expect(await request('data/get',session)).toBe(200);
  expect(await request('run-data/query',settings)).toBe(200);
  expect(await request('data/future')).toBe(200);
  expect(handled).toBe(3);
});
