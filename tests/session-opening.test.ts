import {expect,it} from 'vitest';
import {service} from './fixtures/server.js';
import {choice} from './fixtures/world.js';
import {installZip,manifest,pack} from './fixtures/plugins/index.js';
import {environment} from './fixtures/session-sources.js';

it('keeps details, directory, subscriptions and thread histories separate across saves',async()=>{
  const {setup,call,request}=await service();
  const {session,sessionId,runs}=await setup();
  await installZip(call,await pack());
  const other=(await call('/world-sessions','POST',choice)).sessionId;
  await call(session+'/threads','POST',{id:'side'});
  const before=await call(session);
  const [detail,directory,main,side]=await Promise.all([
    call(session),call(session+'/ui'),call(runs),call(session+'/threads/side/runs')
  ]);
  expect(detail).toEqual(before);
  expect(detail.sessionId).toBe(sessionId);
  expect(detail).not.toHaveProperty('main');
  expect(Object.keys(directory).sort()).toEqual(['ui','uiErrors']);
  expect(detail.runtimeConfig.ui).toEqual({slots:[],messageRules:[],messageRuleOrder:[]});
  expect(main.items).toHaveLength(1);
  expect(side).toEqual({items:[],tipEntryId:null,activeRunId:null,hasMore:false,nextCursor:null});
  const ref={providerType:'plugin',providerId:manifest.id};
  const {version,components}=directory.ui.find((p:typeof ref)=>p.providerId===manifest.id);
  const [source]=await call(session+'/ui/components','POST',{...ref,version,components});
  const headers={'X-SR-Binding':source.binding.token};
  for(const path of [session,'/world-sessions/'+sessionId,'/agent-definitions','/agent-definitions/items/narrative'])
    expect((await request(path,'GET',undefined,headers)).status).toBe(403);
  expect((await request('/world-sessions/'+sessionId,'PATCH',{title:'ignored'},headers)).status).toBe(403);
  for(const path of ['','/threads','/threads/main/runs','/events']){
    const response=await request('/sessions/'+other+path,'GET',undefined,headers);
    await response.body?.cancel();
    expect(response.status).toBe(403);
  }
  expect((await request('/agent/execute','POST',{sessionId:other,agentId:'narrative',input:'x'},headers)).status).toBe(403);
  expect((await request(session+'/ui/prepare','POST',{enter:true})).status).toBe(404);
  expect((await request(session+'/providers/components','POST',{})).status).toBe(404);
});

it('performs no DML during repeated reads or a lost default model race',async()=>{
  const {db,open,sessions,runtime,thread,target,events}=await environment();
  const count=()=>db.prepare('SELECT total_changes() AS n').get()!.n;
  const baseline=sessions.get('s'),start=count();
  for(let n=0;n<5;n++){
    const handle=open();
    await handle.directory();
    handle.describe();
    thread.tip(target);
    thread.showPage(target,{});
    await runtime.patch('s',{onlyIfModelUnset:true});
  }
  expect(count()).toBe(start);
  expect(sessions.get('s')).toEqual(baseline);
  expect(events).toEqual([]);
});
