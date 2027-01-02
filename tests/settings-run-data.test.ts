import {expect,it} from 'vitest';
import {service} from './fixtures/server.js';
import {installZip,pack} from './fixtures/plugins/index.js';
import {choice} from './fixtures/world.js';
import {modelServer} from './fixtures/model-server.js';

const plugin='/plugins/demo/test';
const address={scope:'settings',scopeId:'',key:'key'};
function gate(){
  let resolve!:()=>void;
  const promise=new Promise<void>(done=>{resolve=done;});
  return {promise,resolve};
}
const headers=(token:string)=>({'X-SR-Binding':token});
it('allows only one plugin data creator and one writer per version across settings requests',async()=>{
  const {call,request}=await service();
  await installZip(call,await pack());
  const settings=headers((await call(plugin+'/pages/settings')).binding.token);
  const path=plugin+'/data/';
  async function race(ifMatch?:{id:string;version:number}){
    const responses=await Promise.all(['first','second'].map(value=>
      request(path+'set','POST',{...address,value,ifMatch},settings)));
    expect(responses.map(r=>r.status).sort()).toEqual([200,409]);
    const success=responses.find(r=>r.ok)!;
    expect(await responses.find(r=>!r.ok)!.json()).toMatchObject({errorCode:'VERSION_CONFLICT'});
    const stored=await call(path+'get','POST',address,settings);
    expect(await success.json()).toMatchObject({data:stored});
    expect(stored.value).toBe(responses[0]!.ok?'first':'second');
    return stored;
  }
  const {id,version}=await race();
  expect(version).toBe(1);
  expect(await race({id,version})).toMatchObject({id,version:2});
});

it('authorizes settings data by purpose, active instance, plugin and target on each request',async()=>{
  let denied='',wait=false;
  const entered=gate(),resume=gate();
  const model=await modelServer('ok','ok');
  const {setup,call,request}=await service(model.url,async sid=>{
    if(wait){entered.resolve();await resume.promise;}
    return sid!==denied;
  });
  const {session,sessionId,runs}=await setup();
  const second=await call('/world-sessions','POST',choice);
  await installZip(call,await pack());
  const source=(await call(session+'/ui')).ui.find((item:{providerId:string})=>item.providerId==='demo/test');
  const [item]=await call(session+'/ui/components','POST',{providerType:'plugin',providerId:'demo/test',version:source.version,components:source.components});
  const component=headers(item.binding.token);
  const setting=await call(plugin+'/pages/settings'),settings=headers(setting.binding.token);
  const data=plugin+'/data/',read=plugin+'/run-data/';
  await call(data+'set','POST',{...address,value:7},settings);
  expect(await call(data+'get','POST',address,settings)).toMatchObject({value:7});
  expect((await call(data+'list','POST',{scope:address.scope,scopeId:''},settings)).items).toHaveLength(1);
  await call(data+'delete','POST',address,settings);
  expect(await call(data+'get','POST',address,settings)).toBeNull();
  const key='scene';
  const runId=(await call(runs)).items[0].id;
  const single=runs+'/'+runId+'/data/';
  await call(single+'set','POST',{key,value:1,version:0},component);
  await expect(call(single+'set','POST',{key,value:9,version:0},component)).rejects.toThrow('VERSION_CONFLICT');
  expect(await call(read+'get','POST',{sessionId,runId,key},settings)).toEqual({key,value:1,version:1});
  expect(await call(read+'get','POST',{sessionId,runId,key:'missing'},settings)).toBeNull();
  expect(await call(read+'query','POST',{sessionId:second.sessionId,key},settings)).toEqual({items:[],nextCursor:null});
  await expect(call(read+'get','POST',{sessionId:second.sessionId,runId,key},settings)).rejects.toThrow();
  await call(runs,'POST',{agentId:'narrative',input:'first'});
  const latest=(await call(runs)).items[0].id;
  await call(runs+'/'+latest+'/data/set','POST',{key,value:2},component);
  const first=await call(read+'query','POST',{sessionId,key,limit:1},settings);
  expect(first.items).toEqual([{key,runId:latest,value:2,version:1}]);
  expect(first.nextCursor).toBeTruthy();
  const query={key,sessionId,cursor:first.nextCursor};
  denied=sessionId;
  expect((await request(read+'query','POST',query,settings)).status).toBe(403);
  denied='';
  await call(runs,'POST',{agentId:'narrative',input:'second'});
  expect(await call(read+'query','POST',query,settings)).toEqual({items:[{key,runId,value:1,version:1}],nextCursor:null});
  expect((await call(runs+'/data/query','POST',{key},component)).items.map((v:{value:number})=>v.value)).toEqual([2,1]);
  for(const change of [{cursor:first.nextCursor+'x'},{key:'different'},{sessionId:second.sessionId}]){
    await expect(call(read+'query','POST',{...query,...change},settings)).rejects.toThrow('INVALID_CURSOR');
  }
  for(const path of [single+'set',single+'delete',read+'set',read+'delete',runs,session+'/world/state/query',
    '/agent/complete','/capabilities/tts',plugin+'/retry','/plugins/other/test/data/get',data+'get?sessionId='+sessionId]){
    expect((await request(path,'POST',address,settings)).status,path).toBe(403);
  }
  for(const path of ['/deployment',runs,plugin+'/pages/settings','/plugins','/worlds','/api-model-configs',session+'/threads/main/usage']){
    expect((await request(path,'GET',undefined,settings)).status,path).toBe(403);
  }
  for(const invalid of [{},component,headers(''),headers('invalid')]){
    expect((await request(read+'query','POST',{sessionId,key},invalid)).status).toBe(403);
  }
  expect((await request(read+'get','POST',{sessionId,runId,key,namespace:'world'},settings)).status).toBe(400);
  expect((await request(data+'get','POST',address,headers('invalid'))).status).toBe(403);
  expect((await request(plugin+'/retry','POST',undefined,component)).status).toBe(403);
  expect((await request(runs+'/tail','DELETE',undefined,component)).status).toBe(400);
  await call(runs+'/tail','DELETE');
  await call(runs+'/tail','DELETE');
  await expect(call(read+'query','POST',query,settings)).rejects.toThrow('INVALID_CURSOR');
  expect((await call(read+'query','POST',{sessionId,key},settings)).items).toHaveLength(1);
  wait=true;
  const pending=request(read+'query','POST',{sessionId,key},settings);
  await entered.promise;
  try{await call(plugin+'/retry','POST');}finally{resume.resolve();}
  expect((await pending).status).toBe(403);
  expect((await request(data+'set','POST',{...address,value:1},settings)).status).toBe(403);
  const replacement=await call(plugin+'/pages/settings');
  expect(replacement.instanceId).not.toBe(setting.instanceId);
  const fresh=headers(replacement.binding.token);
  expect(await call(data+'get','POST',address,fresh)).toBeNull();
  await call(plugin+'/enabled','PATCH',{enabled:false});
  expect((await request(data+'get','POST',address,fresh)).status).toBe(403);
},20000);
