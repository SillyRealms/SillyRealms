import {readFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {expect,it} from 'vitest';
import {browser} from '../fixtures/browser.js';
import {paperPreset,paperWorld} from '../fixtures/content.js';

const sizes=[390,1280].flatMap(width=>['neutral-gray','warm-white'].map(theme=>({width,theme})));
it.each(sizes)('imports current content and exports the current draft at $width in $theme',async({width,theme})=>{
  const {page,webOrigin,call,frame,errors}=await browser([],resolve('apps/server/dist/bootstrap'));
  await page.setViewportSize({width,height:844});
  await page.addInitScript(id=>localStorage.setItem('sr:appearance',JSON.stringify({id})),theme);
  await page.goto(webOrigin+'/');
  await page.locator('.sr-world-card').first().waitFor();
  expect(await page.locator('html').getAttribute('data-theme-id')).toBe(theme);
  async function uploadWorld(value:unknown){
    const result=page.waitForResponse(r=>r.url().endsWith('/worlds/import')&&r.request().method()==='POST');
    await page.locator('[data-world-viewport] input[type=file]').setInputFiles({
      name:'world.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(value)),
    });
    return (await result).json();
  }
  expect(await uploadWorld({...paperWorld(),specVersion:'1.0'})).toMatchObject({errorCode:'WORLD_SPEC_UNSUPPORTED'});
  await page.getByText('当前 SR 不支持该世界卡协议。',{exact:true}).first().waitFor();
  expect(await uploadWorld(paperWorld())).toMatchObject({success:true,data:{id:'paper'}});
  await page.locator('[data-world-section=openings]').click();
  await page.locator('[data-action=create-session]').click();
  await page.getByRole('dialog').getByRole('button',{name:'创建会话'}).click();
  await page.waitForURL('**/#/sessions/*');
  await frame.getByLabel('输入消息').waitFor();

  const presets=webOrigin+'/?page=agent-definitions&id=narrative';
  await page.goto(presets);
  const title=page.locator('input[data-definition]');
  await title.waitFor();
  async function upload(value:unknown){
    const result=page.waitForResponse(r=>r.url().endsWith('/agent-definitions')&&r.request().method()==='POST');
    await page.locator('[data-agent-workspace] input[type=file]').setInputFiles({
      name:'preset.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(value)),
    });
    return (await result).ok();
  }
  expect(await upload({...paperPreset,version:1})).toBe(false);
  expect(await upload(paperPreset)).toBe(true);
  await expect.poll(()=>title.inputValue()).toBe('Paper');
  await title.fill('Unsaved');
  await page.getByLabel('更多操作',{exact:true}).click();
  const download=page.waitForEvent('download');
  await page.getByRole('menuitem',{name:'导出',exact:true}).click();
  const exported=JSON.parse(await readFile(await (await download).path(),'utf8'));
  expect(exported).toMatchObject({name:'Unsaved',specVersion:'1.1'});
  expect(exported).not.toHaveProperty('version');
  expect((await call('/agent-definitions/items/'+exported.id)).definition.name).toBe('Paper');
  await page.reload();
  await title.waitFor();
  expect(await upload({...exported,id:'reimported'})).toBe(true);
  await expect.poll(()=>title.inputValue()).toBe('Unsaved');
  expect(errors).toEqual([]);
},45000);
