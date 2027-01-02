import {resolve} from 'node:path';
import {expect,it} from 'vitest';
import {browser} from '../fixtures/browser.js';
import {installZip,completedPack,manifest,pack} from '../fixtures/plugins/index.js';

it.each([
  {width:1280,theme:'warm-white',locale:'zh-CN',label:'插件能力',intro:'简介',
    tags:['模板变量','动态上下文','工具','Hook','组件','消息规则','预设']},
  {width:390,theme:'neutral-gray',locale:'en',label:'Capabilities',intro:'Description',
    tags:['Template variables','Dynamic context','Tools','Hooks','Components','Message rules','Presets']},
  {width:340,theme:'neutral-gray',locale:'ja',label:'プラグイン機能',intro:'説明',
    tags:['テンプレート変数','動的コンテキスト','ツール','フック','コンポーネント','メッセージルール','プリセット']},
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
  expect(await page.locator('dt').allTextContents()).toContain(label);
  expect(await page.getByRole('button',{name:label,exact:true}).count()).toBe(0);
  const badges=page.locator('dd [data-kind]');
  expect(await badges.allTextContents()).toEqual(tags);
  expect(await page.locator('dd [data-kind]:is([title],[tabindex],button,a)').count()).toBe(0);
  expect(await page.locator('dl:visible').evaluate(el=>el.scrollWidth<=el.clientWidth+1)).toBe(true);
  expect(await page.getByRole('switch').count()).toBe(1);
  expect(await page.locator('#plugin-pin').count()).toBe(0);
  await page.getByText('demo/test#story',{exact:true}).waitFor();
  if(process.env.SR_PRESET_SHOTS)await page.screenshot({path:process.env.SR_PRESET_SHOTS+'/capabilities-'+locale+'.png'});
  await page.locator('#plugin-enabled').click();
  await expect.poll(()=>page.locator('#plugin-enabled').isChecked()).toBe(false);
  expect(await badges.allTextContents()).toEqual(tags);
  expect(await page.getByRole('switch').count()).toBe(1);
  expect(await page.locator('#plugin-pin').count()).toBe(0);
  expect(requests.some(r=>r.path.endsWith('/capabilities'))).toBe(false);
  expect(requests.some(r=>r.path.includes('/pages/settings')||r.path.endsWith('/components')||r.path.endsWith('/extensions'))).toBe(false);
  expect(await page.locator('[data-plugin-list] a').filter({hasText:'sillyrealms/world'}).count()).toBe(0);
  expect(errors).toEqual([]);
},25000);

it('shows all plugin tags but only allows model-callable skills and rechecks picks after an update',async()=>{
  const {page,webOrigin,call,errors}=await browser([],resolve('apps/server/dist/bootstrap'));
  await installZip(call,await completedPack('demo/events',''));
  await installZip(call,await pack({id:'demo/skills',name:'Skills',specVersion:"0.4",version:'1.0.0'},'',{
    'skills/sample/SKILL.md':'---\ndescription: Sample skill\n---\nSample body',
  }));
  await installZip(call,await pack({id:'demo/manual',name:'Manual',specVersion:'0.4',version:'1.0.0'},'',{
    'skills/manual/SKILL.md':'---\ndescription: Manual only\ndisable-model-invocation: true\n---\nSample body',
  }));
  await page.goto(webOrigin+'/#/plugins/demo/events');
  const badges=page.locator('dd [data-kind]');
  await badges.first().waitFor();
  expect(await badges.allTextContents()).toEqual(['Hook']);
  await page.goto(webOrigin+'/#/plugins/demo/skills');
  await expect.poll(()=>badges.allTextContents()).toEqual(['技能']);
  expect(await page.getByRole('switch').count()).toBe(1);
  await page.goto(webOrigin+'/#/plugins/demo/manual');
  await page.locator('dd').getByText('demo/manual',{exact:true}).waitFor();
  expect(await badges.allTextContents()).toEqual(['技能']);
  await page.goto(webOrigin+'/?page=agent-definitions&id=narrative');
  await page.getByRole('button',{name:'添加插件'}).click();
  const dialog=page.getByRole('dialog',{name:'添加插件'});
  const skills=dialog.locator('[data-plugin="demo/skills"]');
  const confirm=dialog.getByRole('button',{name:'添加',exact:true});
  await skills.getByText('技能',{exact:true}).waitFor();
  for(const id of ['demo/events','demo/manual']){
    const row=dialog.locator('[data-plugin="'+id+'"]');
    expect(await row.locator('[data-kind]').count()).toBe(0);
    expect(await row.getByText('此插件无需添加到预设，启用后即可使用。').isVisible()).toBe(true);
    expect(await row.getByRole('checkbox').isDisabled()).toBe(true);
  }
  expect(await confirm.isDisabled()).toBe(true);
  const checkbox=skills.getByRole('checkbox');
  await checkbox.check();
  expect(await confirm.isEnabled()).toBe(true);
  await installZip(call,await completedPack('demo/skills','',undefined,'2.0.0'));
  await page.evaluate("window.dispatchEvent(new Event('focus'))");
  await skills.getByText('此插件无需添加到预设，启用后即可使用。').waitFor();
  expect(await checkbox.isDisabled()).toBe(true);
  expect(await checkbox.isChecked()).toBe(false);
  expect(await confirm.isDisabled()).toBe(true);
  expect(errors).toEqual([]);
},20000);

it('opens a settings-only plugin independently of its empty capability row',async()=>{
  const {page,webOrigin,call,frame,errors}=await browser([]);
  const settings={id:'demo/settings',name:'Settings only',specVersion:'0.4',version:'1.0.0',pages:manifest.pages};
  await installZip(call,await pack(settings,'',{'components/Setting.tsx':'export default ()=> <button>配置示例</button>;'}));
  await page.goto(webOrigin+'/#/plugins/'+settings.id);
  await page.locator('#plugin-enabled').waitFor();
  expect(await page.locator('#plugin-pin').count()).toBe(0);
  expect(await page.locator('dd [data-kind]').count()).toBe(0);
  await page.locator('dd').getByText('暂无',{exact:true}).waitFor();
  const settingsTab=page.getByRole('button',{name:'插件设置',exact:true});
  await settingsTab.click();
  await frame.getByRole('button',{name:'配置示例'}).waitFor();
  await page.getByRole('button',{name:'插件管理',exact:true}).click();
  await page.locator('#plugin-enabled').click();
  await settingsTab.waitFor({state:'detached'});
  expect(await page.locator('dd [data-kind]').count()).toBe(0);
  expect(errors).toEqual([]);
},20000);

it('discloses global deletion metadata before installation and in plugin details',async()=>{
  const {page,webOrigin}=await browser([]);
  await page.goto(webOrigin+'/#/plugins');
  await page.getByRole('button',{name:'安装插件',exact:true}).click();
  const dialog=page.getByRole('dialog');
  await dialog.getByRole('button',{name:'本地 ZIP'}).click();
  const id='demo/cleanup';
  const buffer=await pack({id,name:'Cleanup',specVersion:'0.4',version:'1.0.0',
    runtime:{entry:'quickjs',path:'runtime/main.js',hooks:['runDeleted']}},'({hooks:{"runDeleted"(){}}})');
  await dialog.locator('input[type=file]').setInputFiles({name:'events.zip',mimeType:'application/zip',buffer});
  await dialog.getByRole('button',{name:'下一步'}).click();
  const scope=/所有会话和对话.*私有对话.*不含消息正文/;
  await dialog.getByText(scope).waitFor();
  await dialog.getByRole('button',{name:'确认安装'}).click();
  await dialog.waitFor({state:'hidden'});
  await page.waitForURL(webOrigin+'/#/plugins/'+id);
  await page.getByText(scope).waitFor();
  expect(await page.locator('dd [data-kind]').allTextContents()).toEqual(['Hook']);
},20000);
