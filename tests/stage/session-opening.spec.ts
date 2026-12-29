import {expect,it} from 'vitest';
import {browser} from '../fixtures/browser.js';
import {installZip,pack} from '../fixtures/plugins/index.js';

it('subscribes before independent reads, drains pending events and limits refreshes to changed data',async()=>{
  const {call,setup,requests,errors,page,frame,enter}=await browser(['ok']);
  const {sessionId,session,runs}=await setup();
  const ui=session+'/ui';
  const reads=(path:string)=>requests.filter(r=>r.method==='GET'&&r.path.split('?')[0]===path).length;
  let release!:()=>void;
  const blocking=new Promise<void>(resolve=>{release=resolve;});
  await page.route('**'+ui,async route=>{
    const result=await route.fetch();
    await blocking;
    await route.fulfill({response:result});
  },{times:1});
  const entering=enter(sessionId);
  try{
    await expect.poll(()=>[reads(session),reads(ui),reads(runs)]).toEqual([1,1,1]);
    const opened=requests.filter(r=>r.path.startsWith(session));
    expect(opened[0]?.path).toBe(session+'/events');
    expect(opened.some(r=>r.method!=='GET')).toBe(false);
    await call(session,'PATCH',{title:'While loading'});
    await call(runs,'POST',{agentId:'narrative',input:'From another window'});
  }finally{release();}
  await entering;
  const title=page.locator('[data-session-detail] h1');
  await expect.poll(()=>title.textContent()).toBe('While loading');
  await frame.getByText('Okay',{exact:true}).first().waitFor();
  expect(await frame.getByText('From another window',{exact:true}).count()).toBe(1);
  const draft=frame.getByLabel('输入消息');
  await draft.fill('Keep my draft');
  const details=reads(session);
  await installZip(call,await pack(undefined,undefined,{'components/Widget.tsx':"export default ()=> <b>Late arrival</b>"}));
  await frame.getByText('Late arrival').waitFor();
  expect(reads(ui)).toBeGreaterThan(1);
  expect(reads(session)).toBe(details);
  const directories=reads(ui);
  await call(session,'PATCH',{title:'New title'});
  await expect.poll(()=>title.textContent()).toBe('New title');
  expect(reads(ui)).toBe(directories);
  expect(reads(runs)).toBe(1);
  expect(reads(session+'/threads')).toBe(0);
  expect(requests.filter(r=>r.path===session&&r.method==='PATCH')).toHaveLength(0);
  expect(await draft.textContent()).toBe('Keep my draft');
  expect(errors).toEqual([]);
},30000);

it('rechecks mismatched revisions and never loads files from a stale world directory',async()=>{
  const {call,setup,requests,errors,page,frame,enter}=await browser([]);
  const {sessionId,session,runs}=await setup();
  await page.route('**'+session+'/ui',async route=>{
    const response=await route.fetch(),json=await response.json();
    json.data.ui.push({providerType:'world',providerId:'demo',version:'999',name:'Old',
      components:[{id:'Old',path:'components/Old.tsx'}],messageRules:[],
      slots:[{id:'old',name:'Old',component:'Old',slot:'header'}]});
    await route.fulfill({response,json});
  },{times:1});
  await enter(sessionId);
  const count=(path:string)=>requests.filter(r=>r.path===path&&r.method==='GET').length;
  expect([count(session),count(session+'/ui'),count(runs)]).toEqual([2,2,1]);
  expect(requests.some(r=>r.path.endsWith('/components'))).toBe(false);
  await call(session,'PATCH',{observationEnabled:true});
  await call(session,'PATCH',{title:'Another window'});
  await page.getByRole('heading',{name:'Another window',exact:true}).waitFor();
  await page.getByRole('button',{name:'会话面板',exact:true}).click();
  await page.locator('#tab-observations').click();
  expect(await page.locator('#session-observe').isChecked()).toBe(false);
  expect(await frame.getByLabel('输入消息').isEnabled()).toBe(true);
  expect(errors).toEqual([]);
},30000);

it('surfaces a required world variable at its template location while retaining the unsent input',async()=>{
  const {call,setup,frame,enter,model}=await browser([]);
  const {sessionId,runs}=await setup();
  const path='/agent-definitions/items/narrative';
  const {definition,revision}=await call(path);
  await call(path,'PUT',{expectedRevision:revision,definition:{...definition,useWorld:false,plugins:[],
    instructions:[{id:'welcome',content:'Hello <%- world.user.name %>',enabled:true}]}});
  await enter(sessionId);
  const draft=frame.getByLabel('输入消息');
  await draft.fill('Keep me');
  await draft.press('Control+Enter');
  await frame.getByText(/TEMPLATE_VARIABLE_MISSING.*welcome.*world/).first().waitFor();
  expect(await draft.textContent()).toContain('Keep me');
  expect(model.requests).toHaveLength(0);
  expect((await call(runs)).items).toHaveLength(1);
},30000);
