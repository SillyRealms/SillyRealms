import {expect,it} from 'vitest';
import {browser} from '../fixtures/browser.js';
import {installZip,manifest,pack} from '../fixtures/plugins/index.js';

it.each([[1280,'warm-white'],[375,'neutral-gray'],[355,'neutral-gray']] as const)('keeps world and ordered plugin choices independent at %i px',async(width,theme)=>{
  const {page,webOrigin,requests,errors,call}=await browser([]);
  await page.setViewportSize({width,height:812});
  await page.addInitScript(id=>localStorage.setItem('sr:appearance',JSON.stringify({id})),theme);
  const route='/agent-definitions/items/narrative';
  for(const name of ['a','b','off']){
    const skills=name==='b'?{'skills/sample/SKILL.md':'---\ndescription: Sample skill\n---\nSample body'}:undefined;
    await installZip(call,await pack({...manifest,id:'demo/'+name,name:name==='a'?'天气预报':name==='b'?'酒馆记忆':'长名称'.repeat(25),agents:undefined},undefined,skills));
  }
  await call('/plugins/demo/off/enabled','PATCH',{enabled:false});
  await page.goto(webOrigin+'/?page=agent-definitions&id=narrative');
  const world=page.getByRole('switch',{name:'世界资料'});
  const row=(id:string)=>page.locator('[data-plugin="demo/'+id+'"]');
  const more=page.getByRole('button',{name:'更多配置'});
  await more.waitFor();
  expect(await more.getAttribute('aria-expanded')).toBe('false');
  expect(await world.count()).toBe(0);
  await more.click();
  const add=page.getByRole('button',{name:'添加插件',exact:true});
  const dialog=page.getByRole('dialog',{name:'添加插件'});
  expect(await world.isChecked()).toBe(false);
  await world.click();
  expect(await row('a').count()).toBe(0);
  await add.click();
  await dialog.waitFor();
  const help=dialog.getByRole('button',{name:'插件在预设中的作用'});
  const heading=dialog.getByRole('heading',{name:'添加插件',exact:true});
  // Sample both positions in one frame while the dialog is animating in.
  const [titleBox,helpBox]=await heading.evaluate((title,button)=>{
    const box=(el:typeof title)=>{
      const {x,y,width,height}=el.getBoundingClientRect();
      return {x,y,width,height};
    };
    return [box(title),box(button)] as const;
  },await help.elementHandle());
  expect(helpBox.x).toBeGreaterThanOrEqual(titleBox.x+titleBox.width);
  expect(Math.abs(helpBox.y+helpBox.height/2-titleBox.y-titleBox.height/2)).toBeLessThan(2);
  expect(await row('a').locator('[data-kind]').allTextContents()).toEqual(['模板变量','动态上下文','工具']);
  expect(await row('b').locator('[data-kind]').allTextContents()).toEqual(['模板变量','动态上下文','工具','技能']);
  await help.click();
  const tip=dialog.getByRole('tooltip');
  await tip.waitFor();
  expect(await tip.innerText()).toContain('模板变量、动态上下文、工具和技能');
  expect(await tip.innerText()).toContain('即使不添加，已启用的插件也能响应事件（Hook）、显示界面和主动发起调用');
  expect(await tip.evaluate(el=>el.scrollHeight<=el.clientHeight+1&&el.scrollWidth<=el.clientWidth+1)).toBe(true);
  if(process.env.SR_PRESET_SHOTS)await page.screenshot({animations:'disabled',path:process.env.SR_PRESET_SHOTS+'/help-'+width+'.png'});
  await page.keyboard.press('Escape');
  await tip.waitFor({state:'hidden'});
  expect(await dialog.isVisible()).toBe(true);
  const check=(id:string)=>row(id).getByRole('checkbox');
  expect(await check('off').isDisabled()).toBe(true);
  expect(await row('off').evaluate(el=>el.scrollWidth<=el.clientWidth+1)).toBe(true);
  await check('a').check();
  await page.keyboard.press('Escape');
  await dialog.waitFor({state:'hidden'});
  expect(await row('a').count()).toBe(0);
  await add.click();
  expect(await check('a').isChecked()).toBe(false);
  await check('a').check();
  await check('b').check();
  if(process.env.SR_PRESET_SHOTS)await page.screenshot({path:process.env.SR_PRESET_SHOTS+'/choose-'+width+'.png'});
  await dialog.getByRole('button',{name:'添加',exact:true}).click();
  await row('a').getByText('天气预报',{exact:true}).waitFor();
  expect(await row('a').locator('[data-kind]').allTextContents()).toEqual(['模板变量','动态上下文','工具','Hook','组件']);
  expect(await row('a').getByRole('switch').count()).toBe(0);
  expect(await row('off').count()).toBe(0);
  expect(await row('a').evaluate(el=>el.scrollWidth<=el.clientWidth+1)).toBe(true);
  await row('b').getByLabel(/上移/).click();
  await row('b').scrollIntoViewIfNeeded();
  if(process.env.SR_PRESET_SHOTS)await page.screenshot({path:process.env.SR_PRESET_SHOTS+'/selected-'+width+'.png'});
  await add.click();
  expect(await dialog.locator('[data-plugin]').count()).toBe(1);
  await dialog.getByRole('button',{name:'取消'}).click();
  await page.getByText('保存',{exact:true}).click();
  await expect.poll(async()=>(await call(route)).definition.plugins).toEqual(['demo/b','demo/a']);
  await call('/plugins/demo/b/enabled','PATCH',{enabled:false});
  await page.reload();
  await more.click();
  await row('b').getByText('已全局停用').waitFor();
  expect(await row('b').getByText('酒馆记忆').isVisible()).toBe(true);
  expect(await world.isChecked()).toBe(true);
  for(const id of ['b','a'])await row(id).getByRole('button',{name:/移除插件/}).click();
  await world.click();
  await page.getByText('保存',{exact:true}).click();
  await expect.poll(async()=>(await call(route)).definition).toMatchObject({useWorld:false,plugins:[]});
  expect(requests.some(r=>r.path.endsWith('/extensions'))).toBe(false);
  expect(errors).toEqual([]);
},30000);

it('preserves an unsaved draft while reloading the plugin catalog and removes missing dependencies explicitly',async()=>{
  const {page,webOrigin,call,errors}=await browser([]);
  const route='/agent-definitions/items/narrative';
  const {definition,revision}=await call(route);
  await call(route,'PUT',{definition:{...definition,plugins:['demo/missing']},expectedRevision:revision});
  await page.goto(webOrigin+'/?page=agent-definitions&id=narrative');
  const name=page.locator('input[data-definition]');
  await name.fill('Unsaved');
  await page.getByRole('button',{name:'更多配置'}).click();
  await page.getByText('未安装',{exact:true}).waitFor();
  await page.route('**/api/v1/plugins',route=>route.abort(),{times:1});
  const failed=page.waitForEvent('requestfailed',r=>r.url().endsWith('/plugins'));
  await page.evaluate("window.dispatchEvent(new Event('focus'))");
  await failed;
  await page.getByText('未安装',{exact:true}).waitFor();
  expect(await name.inputValue()).toBe('Unsaved');
  await page.locator('[data-plugin="demo/missing"]').getByRole('button',{name:/移除插件/}).click();
  await page.getByText('保存',{exact:true}).click();
  await expect.poll(async()=>(await call(route)).definition).toMatchObject({name:'Unsaved',plugins:[]});
  expect(errors).toEqual([]);
},25000);

it('distinguishes plugins with the same localized name and removes only the chosen ID',async()=>{
  const {page,webOrigin,call,errors}=await browser([]);
  for(const id of ['one/calendar','two/calendar']){
    await installZip(call,await pack({...manifest,id,name:id,agents:undefined,locales:{'zh-CN':'locales/zh-CN.json'}},
      undefined,{'locales/zh-CN.json':JSON.stringify({name:'日历'})}));
  }
  await page.goto(webOrigin+'/?page=agent-definitions&id=narrative');
  await page.getByRole('button',{name:'更多配置'}).click();
  await page.getByRole('button',{name:'添加插件'}).click();
  const dialog=page.getByRole('dialog',{name:'添加插件'});
  await dialog.getByRole('checkbox',{name:/two\/calendar/}).check();
  await dialog.getByRole('checkbox',{name:/one\/calendar/}).check();
  await dialog.getByRole('button',{name:'添加',exact:true}).click();
  const rows=page.locator('[data-plugin]');
  expect(await rows.locator('strong').allTextContents()).toEqual(['日历','日历']);
  expect(await rows.locator('small').allTextContents()).toEqual(['two/calendar','one/calendar']);
  await page.getByRole('button',{name:'移除插件 日历 · one/calendar'}).click();
  await page.getByRole('button',{name:'保存',exact:true}).click();
  await expect.poll(async()=>(await call('/agent-definitions/items/narrative')).definition.plugins).toEqual(['two/calendar']);
  expect(errors).toEqual([]);
},25000);
