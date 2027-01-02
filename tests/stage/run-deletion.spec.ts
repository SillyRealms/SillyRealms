import {resolve} from 'node:path';
import {expect,it} from 'vitest';
import {browser,disablePreinstalled} from '../fixtures/browser.js';
import {author} from '../fixtures/extensions/index.js';
import {installZip,pack,manifest,script} from '../fixtures/plugins/index.js';

it.each([
  {locale:'zh-CN',width:1180,theme:'warm-white',label:'删除本轮'},
  {locale:'en',width:390,theme:'neutral-gray',label:'Delete turn'},
  {locale:'ja',width:340,theme:'neutral-gray',label:'このターンを削除'},
])('confirms only the last turn and preserves drafts at $width px',async({width,theme,locale,label})=>{
  const {frame,call,setup,page,model,requests,errors,webOrigin}=await browser(['ok','unicode'],resolve('apps/server/dist/bootstrap'));
  await disablePreinstalled(call);
  const {sessionId,runs}=await setup();
  await call('/app-settings','PATCH',{locale});
  await page.setViewportSize({width,height:800});
  await page.addInitScript(id=>localStorage.setItem('sr:appearance',JSON.stringify({id})),theme);
  const first=await call(runs,'POST',{agentId:'narrative',input:'first'});
  const second=await call(runs,'POST',{agentId:'narrative',input:'second'});
  await page.goto(webOrigin+'/?sessionId='+sessionId);
  const action=frame.getByRole('button',{name:label,exact:true});
  await action.waitFor();
  const draft=frame.getByLabel(/输入消息|Enter a message|メッセージを入力/);
  await draft.fill('unsent');
  expect(await action.count()).toBe(1);
  expect(await action.evaluate(el=>el.parentElement!.querySelector('button:last-of-type')===el&&el.offsetWidth>=32)).toBe(true);
  const dialog=frame.getByRole('dialog');
  for(const cancel of ['escape','close','outside','cancel']){
    await action.click();
    await dialog.waitFor();
    expect(await dialog.evaluate(el=>el.scrollWidth<=el.clientWidth)).toBe(true);
    if(cancel==='escape')await page.keyboard.press('Escape');
    if(cancel==='close')await dialog.locator('header button').click();
    if(cancel==='outside')await page.mouse.click(12,120);
    if(cancel==='cancel')await dialog.locator('footer button').first().click();
    await dialog.waitFor({state:'hidden'});
  }
  const deletes=()=>requests.filter(r=>r.method==='DELETE'&&r.path.startsWith(runs+'/tail'));
  expect(deletes()).toHaveLength(0);
  await action.press('Enter');
  await dialog.waitFor();
  if(process.env.SR_DELETE_SHOTS){
    await page.waitForTimeout(350);
    await page.screenshot({path:process.env.SR_DELETE_SHOTS+'/delete-'+locale+'.png'});
  }
  await dialog.locator('footer button').last().press('Enter');
  await frame.getByText('去🏠吃饭').waitFor({state:'hidden'});
  await expect.poll(()=>deletes().map(r=>r.path)).toEqual([runs+'/tail?runId='+second.runId]);
  expect((await call(runs)).items[0].id).toBe(first.runId);
  expect(await draft.textContent()).toBe('unsent');
  expect(await page.evaluate(id=>sessionStorage.getItem('sr:recovery:'+id),sessionId)).toBeNull();
  expect(requests.some(r=>r.path.endsWith('/usage'))).toBe(false);
  await action.click();
  await dialog.locator('footer button').last().click();
  await action.waitFor({state:'hidden'});
  expect((await call(runs)).items).toHaveLength(1);
  expect(deletes()).toHaveLength(2);
  expect(model.requests).toHaveLength(2);
  expect(errors).toEqual([]);
},30000);

it('accepts an SSE before a lost reply and never retries when both are missing',async()=>{
  const {page,frame,enter,setup,call,requests,model}=await browser(['ok','unicode']);
  const {sessionId,runs}=await setup();
  await call(runs,'POST',{agentId:'narrative',input:'first'});
  await call(runs,'POST',{agentId:'narrative',input:'second'});
  await enter(sessionId);
  const action=frame.locator('.sr-turn-delete');
  async function confirm(){
    await action.click();
    await frame.locator('dialog footer button').last().click();
  }
  await page.route('**/runs/tail?runId=*',async route=>{
    await route.fetch();
    await frame.getByText('去🏠吃饭').waitFor({state:'hidden'});
    await route.abort();
  },{times:1});
  await confirm();
  await expect.poll(()=>action.isEnabled()).toBe(true);
  expect(await frame.getByText(/删除结果未确认/).count()).toBe(0);
  await page.route('**/runs/tail?runId=*',route=>route.abort(),{times:1});
  await confirm();
  await frame.getByText(/删除结果未确认/).waitFor();
  await page.reload();
  await action.waitFor();
  expect((await call(runs)).items).toHaveLength(2);
  expect(requests.filter(r=>r.method==='DELETE')).toHaveLength(2);
  expect(model.requests).toHaveLength(2);
},30000);

it('lets commands target an exact side turn or omit its ID and emits the full receipt before returning',async()=>{
  const {frame,enter,setup,call,errors}=await browser(['ok','ok']);
  const {sessionId,session}=await setup();
  const threadId='private';
  await call(session+'/threads','POST',{id:threadId});
  for(const input of ['first','second'])await call(session+'/threads/private/runs','POST',{agentId:'narrative',input});
  await installZip(call,await pack(manifest,script,{'components/Widget.tsx':`
    import {useSRCommand,useSRRunAPI,useSRSessionEvents,useSRComposer} from '@sillyrealms/sdk'
    export default function Commands(){
      const runs=useSRRunAPI(),events=useSRSessionEvents(),composer=useSRComposer()
      useSRCommand({id:'clean',title:'clean',async execute(){
        const threadId='private'
        const {items}=await runs.query({threadId})
        const seen=[]
        const off=events.subscribe(['run.deleted'],e=>seen.push(e.data))
        try{
          const a=await runs.deleteTail({threadId,runId:items[0].id})
          if(seen.length!==1||seen[0].timestamp!==a.timestamp||a.latestRunId!==items[1].id)throw Error('target')
          const b=await runs.deleteTail({threadId,runId:items[1].id})
          if(seen.length!==2||seen[1].deletedRunId!==b.deletedRunId||b.latestRunId!==null)throw Error('tail')
          await composer.setDraft('cleared')
        }finally{off()}
      }})
      return <span>ready</span>
    }`}));
  await enter(sessionId);
  await frame.getByText('ready',{exact:true}).waitFor();
  const draft=frame.getByLabel('输入消息');
  await draft.fill('/clean');await draft.press('Control+Enter');
  await expect.poll(()=>draft.textContent()).toBe('cleared');
  expect((await call(session+'/threads/private/runs')).items).toEqual([]);
  expect(errors).toEqual([]);
},20000);

it('keeps delete last across both optional switches and drops a stale confirmation',async()=>{
  const {page,frame,call,setup,enter,requests}=await browser(['ok','ok']);
  const {sessionId,runs}=await setup();
  await call(runs,'POST',{agentId:'narrative',input:'one'});
  for(const [id,slot] of [['aside','story.run.aside'],['after','story.after']] as const){
    await installZip(call,await author('demo/'+id,undefined,'',{'components/View.tsx':'export default ()=> <div>Test</div>'},
      undefined,{components:[{id:'View',path:'components/View.tsx'}],slots:[{id,slot,name:id,component:'View'}]}));
  }
  await page.setViewportSize({width:1640,height:820});
  await enter(sessionId);
  const actions=frame.locator('.sr-turn-actions').last();
  const order=()=>actions.locator('button').evaluateAll(buttons=>buttons.map(el=>
    el.hasAttribute('data-story-aside-toggle')?'aside':el.hasAttribute('data-story-after-toggle')?'after':el.getAttribute('aria-label')));
  for(const after of [true,false]){
    if(!after){
      await call('/plugins/demo/after/enabled','PATCH',{enabled:false});
      await page.reload();
    }
    for(const wide of [true,false]){
      await page.setViewportSize({width:wide?1640:360,height:820});
      await expect.poll(order).toEqual(['复制本轮正文','重新生成',...after?['after']:[],...wide?['aside']:[],'删除本轮']);
    }
  }
  await actions.locator('.sr-turn-delete').click();
  const dialog=frame.getByRole('dialog',{name:'删除本轮？'});
  await dialog.waitFor();
  await call(runs,'POST',{agentId:'narrative',input:'next'});
  await dialog.waitFor({state:'hidden'});
  expect(requests.filter(r=>r.method==='DELETE')).toEqual([]);
  expect((await call(runs)).items).toHaveLength(3);
},30000);
