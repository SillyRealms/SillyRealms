import {resolve} from 'node:path';
import {expect,it} from 'vitest';
import {browser} from '../fixtures/browser.js';

it.each([
  {locale:'zh-CN',title:'软件许可与第三方声明',width:1280,id:'warm-white'},
  {locale:'en',title:'Software licenses and notices',width:390,id:'neutral-gray'},
  {locale:'ja',title:'ソフトウェアライセンスと表記',width:340,id:'warm-white'},
])('shows the community license and bundled notices on demand in $locale',async({locale,title,width,id})=>{
  const {page,call,webOrigin,errors}=await browser([],true,resolve('apps/server/dist/bootstrap'));
  await call('/app-settings','PATCH',{locale});
  await page.setViewportSize({width,height:820});
  await page.addInitScript(theme=>localStorage.setItem('sr:appearance',JSON.stringify({id:theme})),id);
  let requests=0;
  page.on('request',r=>{if(r.url()===webOrigin+'/assets/licenses.txt')requests++;});
  await page.goto(webOrigin+'/#/settings');
  const trigger=page.getByRole('button',{name:title,exact:true});
  await trigger.waitFor();
  expect(requests).toBe(0);
  await trigger.click();
  const dialog=page.getByRole('dialog',{name:title});
  const article=dialog.locator('article');
  await article.waitFor();
  expect(await article.locator('h3').first().textContent()).toContain('SRCL-1.0');
  const official=article.locator('section[lang="en"]');
  const translation=article.locator('section[lang="zh-CN"]');
  expect(await official.innerText()).toContain('express written permission');
  expect(await official.innerText()).toContain('creating or playing AI-powered interactive content');
  expect(await official.innerText()).toContain('the English text governs');
  expect(await translation.isVisible()).toBe(false);
  await article.locator('details').filter({has:page.locator('section[lang="zh-CN"]')}).locator('summary').click();
  await translation.waitFor();
  expect(await translation.innerText()).toContain('明确书面授权');
  expect(await translation.innerText()).toContain('创作或游玩 AI 互动内容的通用平台');
  expect(await translation.innerText()).toContain('以英文正式版 LICENSE 为准');
  const text=article.locator('pre');
  expect(await text.isVisible()).toBe(false);
  await article.locator('details').filter({has:page.locator('pre')}).locator('summary').click();
  await text.waitFor();
  const contents=await text.textContent();
  for(const marker of ['Apache License','packages/contracts','packages/sr-sdk','packages/sr-plugin-sdk','THIRD-PARTY-NOTICES.md','react@']){
    expect(contents).toContain(marker);
  }
  expect(await dialog.evaluate(el=>el.scrollWidth<=el.clientWidth)).toBe(true);
  expect(await text.evaluate(el=>el.scrollWidth<=el.clientWidth&&el.scrollHeight>el.clientHeight)).toBe(true);
  await page.keyboard.press('Escape');
  await dialog.waitFor({state:'hidden'});
  await trigger.click();
  await article.waitFor();
  expect(requests).toBe(1);
  expect(errors).toEqual([]);
});
