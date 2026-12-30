import {expect,it} from 'vitest';
import {browser} from '../fixtures/browser.js';
import {textConfig} from '../fixtures/model-credentials.js';

const modelsAsset=/\/assets\/models-.*\.js$/;

it('loads the list before secondary pages and tests a saved model only on demand',async()=>{
  const {setup,page,webOrigin,stageOrigin,requests,errors}=await browser(['ok']);
  const {modelConfigId}=await setup();
  const files:string[]=[];
  page.on('request',request=>{
    const {origin,pathname}=new URL(request.url());
    if(origin===stageOrigin||origin===webOrigin&&pathname.startsWith('/assets/'))files.push(pathname);
  });
  await page.goto(webOrigin);
  const card=page.locator('.sr-world-card').first();
  await card.waitFor();
  expect(files.some(path=>/^\/assets\/(WorldDetailPage|session|models|plugins|settings|TemplateEditor)-/.test(path))).toBe(false);
  expect(files).not.toContain('/frame.html');
  await card.click();
  await page.locator('[data-world-section=openings]').waitFor();
  expect(files.some(path=>/^\/assets\/WorldDetailPage-.*\.js$/.test(path))).toBe(true);
  await page.goBack();
  await card.waitFor();
  await page.locator('#sr-sidebar a[href="#/models"]').click();
  const button=page.locator('[data-action=test-connection]');
  await button.waitFor();
  const tests=()=>requests.filter(r=>r.path==='/api-model-configs/'+modelConfigId+'/test');
  expect(tests()).toHaveLength(0);
  await button.click();
  await expect.poll(()=>button.getAttribute('data-status')).toBe('success');
  expect(tests().map(r=>r.method)).toEqual(['POST']);
  expect(errors).toEqual([]);
},25000);

it('reports a failed model test and cancels an in-flight retry when the selection changes',async()=>{
  const {page,webOrigin,setup,call,errors}=await browser(['failed','hold']);
  const {modelConfigId}=await setup();
  const other=await call('/api-model-configs','POST',{...textConfig,name:'Other'});
  await page.goto(webOrigin+'/#/models/'+modelConfigId);
  const button=page.locator('[data-action=test-connection]');
  await button.click();
  const toast=page.getByRole('alert');
  await toast.waitFor();
  expect(await toast.innerText()).not.toContain(textConfig.apiKey);
  await toast.getByRole('button').click();
  const [retry]=await Promise.all([
    page.waitForRequest(r=>r.url().endsWith('/api-model-configs/'+modelConfigId+'/test')),
    button.click(),
  ]);
  const cancelled=page.waitForEvent('requestfailed',r=>r===retry);
  await page.locator('[data-model-item="'+other.id+'"]').click();
  await cancelled;
  await page.getByRole('heading',{name:'Other'}).waitFor();
  expect(await button.isEnabled()).toBe(true);
  expect(await toast.count()).toBe(0);
  expect(errors).toEqual([]);
},25000);

it('keeps navigation available and discards a slow route after another selection',async()=>{
  const {page,webOrigin,errors}=await browser([]);
  let release!:()=>void;
  const paused=new Promise<void>(resolve=>{release=resolve;});
  await page.route(modelsAsset,async route=>{await paused;await route.continue();});
  await page.goto(webOrigin);
  const request=page.waitForRequest(modelsAsset);
  await page.locator('#sr-sidebar a[href="#/models"]').click();
  await request;
  const response=page.waitForResponse(modelsAsset);
  try{
    await page.locator('#sr-sidebar a[href="#/settings"]').click();
    await page.locator('.settings-page').waitFor();
  }finally{release();}
  await (await response).finished();
  // The global plugin SSE remains open. Wait for the delayed route's render opportunity.
  await page.evaluate('new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))');
  expect(page.url()).toBe(webOrigin+'/#/settings');
  expect(await page.locator('.settings-page').isVisible()).toBe(true);
  expect(errors).toEqual([]);
},25000);

it('keeps the requested URL and allows user-initiated recovery from a missing route asset',async()=>{
  const {page,webOrigin}=await browser([]);
  let navigations=0;
  page.on('request',r=>{if(r.isNavigationRequest())navigations++;});
  await page.route(modelsAsset,route=>route.fulfill({status:404}));
  await page.goto(webOrigin+'/#/models');
  const retry=page.getByRole('button',{name:'重试',exact:true});
  await retry.waitFor();
  expect(navigations).toBe(1);
  expect(page.url()).toBe(webOrigin+'/#/models');
  await page.unroute(modelsAsset);
  await retry.click();
  await page.locator('[data-model-workspace]').waitFor();
  expect(navigations).toBe(2);
},25000);
