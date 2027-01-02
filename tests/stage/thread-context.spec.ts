import {expect,it} from 'vitest';
import {response} from '../fixtures/model-server.js';
import {browser,bundle} from '../fixtures/browser.js';
import {card} from '../fixtures/world.js';
import {textConfig} from '../fixtures/model-credentials.js';
import {narrative} from '../fixtures/world-capabilities/narrative.js';
import {installZip,manifest,pack,script,noHooks} from '../fixtures/plugins/index.js';

it.each(['warm-white','neutral-gray'])('browses effective injections by thread in %s',async theme=>{
  const {page,frame,call,setup,enter,requests,errors,model}=await browser(['ok']);
  await page.addInitScript(id=>localStorage.setItem('sr:appearance',JSON.stringify({id})),theme);
  const {session,sessionId,runs}=await setup();
  const source=script.replace("title:'Example'","title:'帝国历史'").replace("detail:'example'","detail:'帝国、王城、皇室'")
    .replace("'data-'+scope.input","'王城建在两条河流的交汇处。<b>古城</b>'.repeat(30)");
  await installZip(call,await pack({...manifest,runtime:{...manifest.runtime,hooks:undefined}},noHooks(source)));
  await call(runs,'POST',{agentId:'plugin:demo/test#story',input:'first'});
  await call(session+'/threads','POST',{id:'side/a'});
  await enter(sessionId);
  const draft=frame.getByLabel('输入消息'),dialog=frame.getByRole('dialog',{name:'上下文',exact:true});
  const calls=model.requests.length;
  expect(requests.some(r=>r.path.includes('/contexts'))).toBe(false);
  await draft.fill('/context');
  await draft.press('Enter');
  const item=dialog.getByRole('button',{name:'帝国历史'});
  await item.waitFor();
  await dialog.getByRole('button',{name:/^Demo/}).waitFor();
  expect(requests.some(r=>r.path.includes('/contexts/')||r.path.endsWith('/usage'))).toBe(false);
  await item.click();
  await dialog.getByText('帝国、王城、皇室').waitFor();
  expect(await dialog.innerText()).toContain('<b>古城</b>');
  expect(await dialog.innerText()).not.toMatch(/tokens|轮次|[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}/i);
  for(const [name,width,height,max] of [['desktop',1180,800,.8],['mobile',390,780,.9],['landscape',700,360,.9]] as const){
    await page.setViewportSize({width,height});
    await expect.poll(()=>dialog.evaluate((el,max)=>{
      const box=el.getBoundingClientRect(),win=el.ownerDocument.defaultView!;
      return box.width<=960&&box.height<=win.innerHeight*max+1&&box.y>=0&&box.bottom<=win.innerHeight+1&&el.scrollWidth<=el.clientWidth;
    },max)).toBe(true);
    if(process.env.SR_CONTEXT_SHOTS)await page.waitForTimeout(400);
    if(process.env.SR_CONTEXT_SHOTS)await page.screenshot({path:process.env.SR_CONTEXT_SHOTS+'/'+theme+'-'+name+'.png'});
  }
  await dialog.getByRole('button',{name:'返回列表'}).click();
  await dialog.getByRole('combobox').selectOption('side/a');
  await dialog.getByText('此 Thread 暂无有效注入').waitFor();
  await call(session+'/threads/side%2Fa','DELETE');
  await item.waitFor();
  await page.keyboard.press('Escape');
  await dialog.waitFor({state:'hidden'});
  await draft.fill('草稿');
  await frame.getByLabel('命令',{exact:true}).click();
  await frame.getByRole('option',{name:/^上下文/}).click();
  await item.waitFor();
  await page.keyboard.press('Escape');
  await dialog.waitFor({state:'hidden'});
  expect(await draft.innerText()).toBe('草稿');
  expect(model.requests).toHaveLength(calls);
  expect(errors).toEqual([]);
});

it('labels world injections by the active world installation without a plugin identity',async()=>{
  const {frame,call,enter,errors}=await browser(['ok','unchanged']);
  const path='/agent-definitions/items/narrative';
  await call(path,'PUT',{definition:narrative,expectedRevision:(await call(path)).revision});
  await call('/api-model-configs','POST',textConfig);
  const {id:worldId,revision:expectedRevision}=await call('/worlds/import','POST',await bundle('inn'));
  const {sessionId}=await call('/world-sessions','POST',{worldId,expectedRevision,openingId:'morning-service',userCharacterId:'keeper'});
  const main='/sessions/'+sessionId+'/threads/main';
  await call(main+'/runs','POST',{agentId:'narrative',input:'谈起武学'});
  await enter(sessionId);
  const draft=frame.getByLabel('输入消息');
  await draft.fill('/context');
  await draft.press('Enter');
  const dialog=frame.getByRole('dialog',{name:'上下文',exact:true});
  await dialog.getByRole('button',{name:/^小饭馆/}).waitFor();
  const {items}=await call(main+'/contexts');
  const provider={providerType:'world',providerId:worldId};
  expect(items).toMatchObject([{provider,key:'lorebook:martial-world'}]);
  for(const locale of ['en','ja']){
    await call('/app-settings','PATCH',{locale});
    expect(await call(main+'/contexts')).toMatchObject({items,providerNames:[{...provider,name:'小饭馆'}]});
  }
  expect(errors).toEqual([]);
},30000);

it('opens the full latest tool text for any entry in a batch and counts one load per call',async()=>{
  const read=(...ids:string[])=>({name:'read_materials',args:{ids}});
  const {frame,call,enter,errors,requests}=await browser([read('missing','manual','menu','manual'),'ok',
    ...Array.from({length:6},()=>read('manual')),'ok']);
  const path='/agent-definitions/items/narrative';
  await call(path,'PUT',{definition:narrative,expectedRevision:(await call(path)).revision});
  await call('/api-model-configs','POST',textConfig);
  const world=card();
  const lorebook=[
    {id:'martial-world',prompt:'测试武力体系',load:{mode:'onMention',keywords:['武学']}},
    {id:'manual',title:'手册',prompt:'店铺手册',load:{mode:'onDemand',description:'营业说明'}},
    {id:'menu',title:'菜单',prompt:'今日🍜\n面条',load:{mode:'onDemand',description:'今日菜品'}},
  ];
  const {id:worldId,revision:expectedRevision}=await call('/worlds/import','POST',{...world,data:{...world.data,lorebook}});
  const {sessionId}=await call('/world-sessions','POST',{worldId,expectedRevision,openingId:'first',userCharacterId:'me'});
  const main='/sessions/'+sessionId+'/threads/main';
  const run=(input:string)=>call(main+'/runs','POST',{agentId:'narrative',input});
  await run('谈起武学');
  expect((await call(main+'/contexts')).items).toHaveLength(1);
  const list=await call(main+'/contexts?providerType=world&toolName=read_materials');
  expect(list.items).toHaveLength(2);
  const manual={id:'manual',type:'lorebook',title:'手册'},menu={id:'menu',type:'lorebook',title:'菜单'};
  expect(list.items[1].provider).toEqual({providerType:'world',providerId:worldId,toolName:'read_materials',
    data:{items:[manual,menu]}});
  expect(JSON.stringify(list)).not.toContain('店铺手册');
  await enter(sessionId);
  const draft=frame.getByLabel('输入消息');
  await draft.fill('/context');
  await draft.press('Enter');
  const dialog=frame.getByRole('dialog',{name:'上下文',exact:true});
  await dialog.getByText('1 个来源 · 3 条资料').waitFor();
  const row=dialog.getByRole('button',{name:/手册/});
  expect(await row.innerText()).toBe('手册');
  expect(requests.some(r=>r.path.includes('/contexts/'))).toBe(false);
  const single='【世界书 · 手册】\n店铺手册';
  const batch=['{"id":"missing","status":"unavailable"}',single,'【世界书 · 菜单】\n今日🍜\n面条'].join('\n\n');
  const shown=()=>dialog.getByRole('article').getByText(/店铺手册/).textContent();
  await dialog.getByRole('button',{name:'菜单'}).click();
  expect(await shown()).toBe(batch);
  await row.click();
  expect(await shown()).toBe(batch);
  await run('继续');
  await row.getByText('×2').waitFor();
  await expect.poll(shown).toBe(single);
  expect(await dialog.locator('time,details').count()).toBe(0);
  await call(main+'/runs/tail','DELETE');
  await expect.poll(()=>row.innerText()).toBe('手册');
  await expect.poll(shown).toBe(batch);
  await call(main+'/runs/tail','DELETE');
  await dialog.getByText('所选记录已移出有效历史').waitFor();
  expect(await row.count()).toBe(0);
  expect(errors).toEqual([]);
},30000);

it('refreshes the open dialog on admission and expires the selection on deletion',async()=>{
  const reply=response('done');
  const {page,frame,call,setup,enter,errors}=await browser([reply]);
  const {sessionId,runs}=await setup();
  await installZip(call,await pack({...manifest,runtime:{...manifest.runtime,hooks:undefined}},noHooks(script)));
  await enter(sessionId);
  const draft=frame.getByLabel('输入消息');
  await draft.fill('/context');
  await draft.press('Enter');
  const dialog=frame.getByRole('dialog',{name:'上下文',exact:true});
  await dialog.getByText('此 Thread 暂无有效注入').waitFor();
  expect(await dialog.getByRole('combobox').count()).toBe(0);
  const running=call(runs,'POST',{agentId:'plugin:demo/test#story',input:'first'});
  try{
    await reply.received;
    await dialog.getByRole('button',{name:'Example'}).click();
    await dialog.getByText('data-first',{exact:true}).waitFor();
    for(let i=0;i<5;i++){
      await page.keyboard.press('Tab');
      expect(await dialog.evaluate(el=>el.contains(el.ownerDocument.activeElement))).toBe(true);
    }
  }finally{
    reply.release();
    await running;
  }
  await call(runs+'/tail','DELETE');
  await dialog.getByText('所选记录已移出有效历史').waitFor();
  expect(await dialog.innerText()).not.toContain('data-first');
  const box=await frame.locator('body').boundingBox();
  await page.mouse.click(box!.x+6,box!.y+6);
  await dialog.waitFor({state:'hidden'});
  expect(errors).toEqual([]);
},30000);

it('paginates thread IDs and cancels obsolete reads when switching back to main',async()=>{
  const {page,frame,call,setup,enter,errors,requests}=await browser(['ok']);
  const {session,sessionId,runs}=await setup();
  await installZip(call,await pack({...manifest,runtime:{...manifest.runtime,hooks:undefined}},noHooks(script)));
  await call(runs,'POST',{agentId:'plugin:demo/test#story',input:'main-only'});
  for(let i=0;i<101;i++)await call(session+'/threads','POST',{id:'a'+i});
  await enter(sessionId);
  const draft=frame.getByLabel('输入消息');
  await draft.fill('/context');
  await draft.press('Enter');
  const dialog=frame.getByRole('dialog',{name:'上下文',exact:true}),select=dialog.getByRole('combobox');
  await expect.poll(()=>select.locator('option').count()).toBe(102);
  expect(await select.inputValue()).toBe('main');
  expect(requests.filter(r=>r.path.includes('/threads?')&&r.path.includes('cursor='))).not.toHaveLength(0);
  const item=dialog.getByRole('button',{name:'Example'});
  await item.waitFor();
  const gate=response('gate');
  await page.route('**/threads/a1/contexts?*',async route=>{
    gate.arrived();
    await gate.wait;
    await route.continue();
  });
  await select.selectOption('a1');
  try{
    await gate.received;
    expect(await item.count()).toBe(0);
    await select.selectOption('main');
    await item.waitFor();
  }finally{gate.release();}
  await item.click();
  await dialog.getByText('data-main-only',{exact:true}).waitFor();
  expect(await select.inputValue()).toBe('main');
  expect(errors).toEqual([]);
},30000);
