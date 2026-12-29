import {resolve} from 'node:path';
import {expect,it} from 'vitest';
import {browser} from '../fixtures/browser.js';
import {installZip,completedPack,manifest,pack} from '../fixtures/plugins/index.js';

it.each([
  {width:1280,theme:'warm-white',locale:'zh-CN',label:'插件能力',intro:'简介',
    tags:['模板变量','动态上下文','工具','Hook','组件','消息规则','Agent 配置','设置页']},
  {width:390,theme:'neutral-gray',locale:'en',label:'Capabilities',intro:'Description',
    tags:['Template variables','Dynamic context','Tools','Hooks','Components','Message rules','Agent definitions','Settings page']},
  {width:340,theme:'neutral-gray',locale:'ja',label:'プラグイン機能',intro:'説明',
    tags:['テンプレート変数','動的コンテキスト','ツール','フック','コンポーネント','メッセージルール','Agent 設定','設定画面']},
])('shows only manifest capability types, including while disabled, at $width px',async({width,theme,locale,label,intro,tags})=>{
  const {page,webOrigin,call,errors,requests}=await browser([],resolve('apps/server/dist/bootstrap'));
  await call('/app-settings','PATCH',{locale});
  await installZip(call,await pack({...manifest,name:'Memory',description:'Personal memory',
    ui:{...manifest.ui,messageRules:[{id:'note',name:'Note',description:'Show notes',roles:['assistant'],
      pattern:'Hello',replacement:{type:'html',text:'<b>Hi</b>'}}]}}));
  await page.setViewportSize({width,height:800});
  await page.addInitScript(id=>localStorage.setItem('sr:appearance',JSON.stringify({id})),theme);
  await page.goto(webOrigin+'/#/plugins/'+manifest.id);
  await page.locator('#plugin-enabled').waitFor();
  expect(await page.locator('dt').allTextContents()).toContain(intro);
  expect(await page.locator('dd').getByText('Personal memory',{exact:true}).count()).toBe(1);
  const tabs=page.locator('nav').filter({has:page.getByRole('button',{name:label,exact:true})});
  const capabilities=page.getByRole('button',{name:label,exact:true});
  const badges=page.locator('dd [data-kind]');
  expect(await badges.count()).toBe(0);
  await capabilities.click();
  expect(await badges.allTextContents()).toEqual(tags);
  expect(await page.locator('dd [data-kind]:is([title],[tabindex],button,a)').count()).toBe(0);
  expect(await page.locator('dl:visible').evaluate(el=>el.scrollWidth<=el.clientWidth+1)).toBe(true);
  const switches=page.getByRole('switch');
  expect(await switches.count()).toBe(5);
  await switches.nth(2).click();
  await expect.poll(()=>switches.nth(2).isChecked()).toBe(false);
  expect(await badges.allTextContents()).toEqual(tags);
  await page.getByText('demo/test#story',{exact:true}).waitFor();
  if(process.env.SR_PRESET_SHOTS)await page.screenshot({path:process.env.SR_PRESET_SHOTS+'/capabilities-'+locale+'.png'});
  await tabs.getByRole('button').first().click();
  await page.locator('#plugin-enabled').click();
  await expect.poll(()=>page.locator('#plugin-enabled').isChecked()).toBe(false);
  await capabilities.click();
  expect(await badges.allTextContents()).toEqual(tags);
  expect(await switches.first().isDisabled()).toBe(true);
  expect(requests.some(r=>r.path.includes('/setting')||r.path.endsWith('/components')||r.path.endsWith('/extensions'))).toBe(false);
  expect(await page.locator('[data-plugin-list] a').filter({hasText:'sillyrealms/world'}).count()).toBe(0);
  expect(errors).toEqual([]);
},25000);

it('shows one tag each for a skill-only and a hook-only plugin',async()=>{
  const {page,webOrigin,call,errors}=await browser([],resolve('apps/server/dist/bootstrap'));
  await installZip(call,await completedPack('demo/events',''));
  await installZip(call,await pack({id:'demo/skills',name:'Skills',specVersion:"0.2",version:'1.0.0'},'',{
    'skills/sample/SKILL.md':'---\ndescription: Sample skill\n---\nSample body',
  }));
  await page.goto(webOrigin+'/#/plugins/demo/events');
  const badges=page.locator('dd [data-kind]');
  await page.getByRole('button',{name:'插件能力'}).click();
  await badges.first().waitFor();
  expect(await badges.allTextContents()).toEqual(['Hook']);
  await page.goto(webOrigin+'/#/plugins/demo/skills');
  await page.getByRole('button',{name:'插件能力'}).click();
  expect(await badges.allTextContents()).toEqual(['技能']);
  await page.getByRole('switch',{name:'sample'}).waitFor();
  expect(errors).toEqual([]);
},20000);

it('discloses global deletion metadata before installation and in plugin details',async()=>{
  const {page,webOrigin}=await browser([]);
  await page.goto(webOrigin+'/#/plugins');
  await page.getByRole('button',{name:'安装插件',exact:true}).click();
  const dialog=page.getByRole('dialog');
  await dialog.getByRole('button',{name:'本地 ZIP'}).click();
  const id='demo/cleanup';
  const buffer=await pack({id,name:'Cleanup',specVersion:'0.2',version:'1.0.0',
    runtime:{entry:'quickjs',path:'runtime/main.js',hooks:['run.deleted']}},'({hooks:{"run.deleted"(){}}})');
  await dialog.locator('input[type=file]').setInputFiles({name:'events.zip',mimeType:'application/zip',buffer});
  await dialog.getByRole('button',{name:'下一步'}).click();
  const scope=/所有会话和对话.*私有对话.*不含消息正文/;
  await dialog.getByText(scope).waitFor();
  await dialog.getByRole('button',{name:'确认安装'}).click();
  await dialog.waitFor({state:'hidden'});
  await page.goto(webOrigin+'/#/plugins/'+id);
  await page.getByRole('button',{name:'插件能力'}).click();
  await page.getByText(scope).waitFor();
  expect(await page.locator('dd [data-kind]').allTextContents()).toEqual(['Hook']);
},20000);
