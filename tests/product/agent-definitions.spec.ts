import {expect,it} from 'vitest';
import {browser} from '../fixtures/browser.js';
import {installZip,manifest,pack} from '../fixtures/plugins/index.js';

it.each([[1200,'warm-white'],[355,'neutral-gray']] as const)('keeps world and ordered plugin choices independent at %i px',async(width,theme)=>{
  const {page,webOrigin,requests,errors,call}=await browser([]);
  await page.setViewportSize({width,height:812});
  await page.addInitScript(id=>localStorage.setItem('sr:appearance',JSON.stringify({id})),theme);
  const route='/agent-definitions/items/narrative';
  for(const name of ['a','b']){
    await installZip(call,await pack({...manifest,id:'demo/'+name,name:'Shared name '.repeat(18),agents:undefined}));
  }
  await page.goto(webOrigin+'/?page=agent-definitions&id=narrative');
  const world=page.getByRole('switch',{name:'使用世界能力'});
  const row=(id:string)=>page.locator('[data-plugin="demo/'+id+'"]');
  const toggle=(id:string)=>row(id).getByRole('switch');
  await toggle('a').waitFor();
  expect(await toggle('a').isChecked()).toBe(false);
  expect(await row('a').evaluate(el=>el.scrollWidth<=el.clientWidth+1)).toBe(true);
  expect(await row('a').getByRole('switch').count()).toBe(1);
  expect(await world.isChecked()).toBe(false);
  await world.click();
  await toggle('a').click();await toggle('b').click();
  await row('b').getByLabel(/上移/).click();
  await page.getByText('保存',{exact:true}).click();
  await expect.poll(async()=>(await call(route)).definition.plugins).toEqual(['demo/b','demo/a']);
  await call('/plugins/demo/b/enabled','PATCH',{enabled:false});
  await page.reload();
  await row('b').getByText('已全局停用').waitFor();
  expect(await toggle('b').isChecked()).toBe(true);
  expect(await world.isChecked()).toBe(true);
  await toggle('b').click();await toggle('a').click();await world.click();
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
  await page.route('**/api/v1/plugins',route=>route.abort(),{times:1});
  const failed=page.waitForEvent('requestfailed',r=>r.url().endsWith('/plugins'));
  await page.evaluate("window.dispatchEvent(new Event('focus'))");
  await failed;
  await page.getByText('未安装',{exact:true}).waitFor();
  expect(await name.inputValue()).toBe('Unsaved');
  await page.locator('[data-plugin="demo/missing"]').getByRole('switch').click();
  await page.getByText('保存',{exact:true}).click();
  await expect.poll(async()=>(await call(route)).definition).toMatchObject({name:'Unsaved',plugins:[]});
  expect(errors).toEqual([]);
},25000);
