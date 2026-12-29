import {it,expect} from 'vitest';
import {browser} from '../fixtures/browser.js';
import {demo} from '../fixtures/extensions/skill-demo.mjs';

it('confirms a bundled preset once and exposes skills only through the plugin dependency',async()=>{
  const {page,call,requests,webOrigin,errors}=await browser([]);
  await page.goto(webOrigin+'/?page=plugins');
  const file={name:'shop.zip',mimeType:'application/zip',buffer:await demo()};
  async function upload(){
    await page.getByRole('button',{name:'安装插件',exact:true}).click();
    await dialog.getByRole('button',{name:'本地 ZIP'}).click();
    await dialog.locator('input[type=file]').setInputFiles(file);
    await dialog.getByRole('button',{name:'下一步'}).click();
  }
  const dialog=page.getByRole('dialog');
  await upload();
  await dialog.getByText('安装或更新预设').waitFor();
  await dialog.getByText('取消',{exact:true}).click();
  expect((await call('/plugins')).items).toEqual([]);
  await upload();
  await dialog.getByRole('button',{name:'确认安装',exact:true}).click();
  const id='plugin:studio/shop#story',path='/agent-definitions/items/'+encodeURIComponent(id);
  await expect.poll(async()=>(await call('/plugins')).items.length).toBe(1);
  expect(requests.filter(r=>r.path==='/plugins/inspect')).toHaveLength(2);
  expect(requests.filter(r=>r.path==='/plugins/install')).toHaveLength(1);
  expect(requests.filter(r=>r.path.includes('/agent-definitions/items/'))).toHaveLength(0);
  await page.locator('#plugin-enabled').waitFor();
  expect(await page.locator('#plugin-enabled').isChecked()).toBe(false);
  await page.locator('#plugin-enabled').click();
  await expect.poll(()=>page.locator('#plugin-enabled').isChecked()).toBe(true);
  expect(await page.locator('dd [data-kind]').allTextContents()).toEqual(['技能','预设']);
  expect(await page.getByRole('switch').count()).toBe(1);
  expect(requests.some(r=>r.path.endsWith('/capabilities'))).toBe(false);
  await page.goto(webOrigin+'/?page=agent-definitions&id='+encodeURIComponent(id));
  await page.getByRole('button',{name:'更多配置'}).click();
  const row=page.locator('[data-plugin="studio/shop"]');
  await row.getByRole('button',{name:/移除插件/}).waitFor();
  expect(await row.getByRole('switch').count()).toBe(0);
  expect(await page.getByText(/read_skill|run_skill_script|menu-pricing/).count()).toBe(0);
  expect((await call(path)).definition.plugins).toEqual(['studio/shop']);
  expect((await call(path)).source).toBe('studio/shop');
  expect(errors).toEqual([]);
},40000);
