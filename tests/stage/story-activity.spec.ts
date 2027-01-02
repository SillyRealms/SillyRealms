import {resolve} from 'node:path';
import {it,expect} from 'vitest';
import {standard} from '../fixtures/model-credentials.js';
import {browser,disablePreinstalled} from '../fixtures/browser.js';
import {installZip,pack,manifest,script} from '../fixtures/plugins/index.js';

it('loads just the selected call, bounds long results and arguments, and keeps the story in place',async()=>{
  const args={item:'argument'.repeat(300)};
  const invocation={name:'note_demo_test',args};
  const {page,frame,setup,enter,call,requests,errors}=await browser([invocation,invocation,'unicode'],resolve('apps/server/dist/bootstrap'));
  await disablePreinstalled(call);
  await page.addInitScript(()=>localStorage.setItem('sr:appearance',JSON.stringify({id:'warm-white'})));
  const {sessionId,runs}=await setup();
  const extension=structuredClone(manifest);
  extension.runtime.tools[0]!.arguments={item:'string'};
  await installZip(call,await pack(extension,script.replace("text:'saved-'+(prior?.version??0)",
    "text:'saved-'+(prior?.version??0)+'\\n'+('很长的一段测试正文。'.repeat(900))"),{
      'agents/story.json':JSON.stringify({...standard,id:'story',plugins:[manifest.id],context:{maxContextTokens:90000,maxOutputTokens:128}})
    }));
  await call(runs,'POST',{input:'go',agentId:'plugin:demo/test#story'});
  await enter(sessionId);
  await frame.locator('html[data-theme="light"]').waitFor();
  const turn=frame.locator('.sr-turn').last();
  const list=turn.locator('.sr-tools');
  await list.locator('summary').waitFor();
  expect(await list.locator('summary').innerText()).toContain('调用了 2 次工具');
  expect(await list.count()).toBe(1);
  expect(await turn.locator('.sr-message.assistant').count()).toBe(1);
  expect(await turn.locator('.sr-activity + .assistant').innerText()).toContain('去🏠吃饭');
  expect(await turn.locator('.sr-reasoning + .sr-tools').count()).toBe(1);
  const details=()=>requests.filter(r=>r.path.endsWith('/tool-details'));
  await list.locator('summary').click();
  const buttons=list.locator('button');
  await buttons.last().waitFor();
  expect(await buttons.allTextContents()).toEqual(['记录','记录']);
  expect(details()).toHaveLength(0);
  const dialog=frame.getByRole('dialog');
  const content=dialog.locator('.sr-tool-content');
  const size=()=>turn.evaluate(el=>el.getBoundingClientRect().height);
  await expect.poll(()=>list.evaluate(el=>el.getBoundingClientRect().bottom-el.querySelector('ol')!.getBoundingClientRect().bottom)).toBeGreaterThanOrEqual(0);
  const before=await size();
  await buttons.nth(1).click();
  await content.waitFor();
  expect(await content.textContent()).toMatch(/^saved-1/);
  expect(await dialog.locator('header span').textContent()).toBe('2 / 2');
  expect(details()).toHaveLength(1);
  const tools=(await call(runs)).items[0].tools;
  expect(JSON.parse(details()[0]!.body!).resultEntryId).toBe(tools[1].resultEntryId);
  await dialog.getByRole('button',{name:'调用参数'}).click();
  await dialog.locator('pre').waitFor();
  expect(JSON.parse(await dialog.locator('pre').innerText())).toEqual(args);
  expect(details()).toHaveLength(1);
  async function bounded(){
    const result=await dialog.evaluate(el=>{
      const body=el.querySelector('.sr-tool-content')!;
      const rect=el.getBoundingClientRect();
      const args=el.querySelector('pre')!;
      const {innerWidth,innerHeight}=el.ownerDocument.defaultView!;
      const smaller=innerWidth<=600;
      return {height:rect.height,limit:smaller?innerHeight:Math.min(innerHeight*.8,760),
        scroll:body.scrollHeight>body.clientHeight,visible:body.clientHeight>0&&rect.top>=0&&rect.bottom<=innerHeight+1,
        args:args.clientHeight<=(smaller?140:160)&&args.scrollHeight>args.clientHeight&&args.clientHeight>0,
        fits:el.scrollHeight<=el.clientHeight+1&&el.scrollWidth<=el.clientWidth+1};
    });
    expect(result.height).toBeLessThanOrEqual(result.limit+1);
    expect(result).toMatchObject({scroll:true,visible:true,fits:true,args:true});
  }
  await bounded();
  expect(await size()).toBeCloseTo(before,0);
  await dialog.getByRole('button',{name:'上一次调用'}).click();
  await expect.poll(()=>content.textContent()).toMatch(/^saved-0/);
  await dialog.getByRole('button',{name:'下一次调用'}).click();
  await expect.poll(()=>content.textContent()).toMatch(/^saved-1/);
  expect(details()).toHaveLength(2);
  await dialog.getByRole('button',{name:'调用参数'}).click();
  for(const [width,height] of [[1360,1200],[844,320],[375,660]] as const){
    await page.setViewportSize({width,height});
    await bounded();
  }
  await page.keyboard.press('Escape');
  await dialog.waitFor({state:'hidden'});
  await buttons.first().click();
  await content.waitFor();
  expect(details()).toHaveLength(2);
  expect(errors).toEqual([]);
},35000);

it('opens a single call during live narration, retries on demand and keeps it open through settlement',async()=>{
  const {page,frame,setup,enter,call,requests,errors,model}=await browser(['note','hold']);
  const {sessionId,runs}=await setup();
  await installZip(call,await pack());
  await enter(sessionId);
  const run=call(runs,'POST',{agentId:'plugin:demo/test#story',input:'开门'});
  const list=frame.locator('.sr-tools');
  await list.getByText('调用了 1 次工具').click();
  const row=list.getByRole('button',{name:'记录 · 成功'});
  await row.waitFor();
  expect(requests.some(r=>r.path.endsWith('/tool-details'))).toBe(false);
  await page.route('**/tool-details',route=>route.fulfill({
    status:404,headers:{'Access-Control-Allow-Origin':'*'},json:{success:false,errorCode:'RECORD_NOT_FOUND'}
  }),{times:1});
  await row.click();
  const dialog=frame.getByRole('dialog');
  await dialog.getByRole('button',{name:'重试'}).click();
  await dialog.getByText('saved-0').waitFor();
  expect(await dialog.getByRole('button',{name:'下一次调用'}).count()).toBe(0);
  model.release();
  await run;
  await frame.locator('.sr-turn').last().locator('.sr-turn-actions').waitFor({state:'attached'});
  expect(await dialog.isVisible()).toBe(true);
  await dialog.getByRole('button',{name:'关闭'}).click();
  await row.click();
  await dialog.getByText('saved-0').waitFor();
  expect(requests.filter(r=>r.path.endsWith('/tool-details'))).toHaveLength(2);
  expect(errors).toEqual([]);
},20000);
