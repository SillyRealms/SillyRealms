import {expect,it} from 'vitest';
import {browser,bundle} from '../fixtures/browser.js';

it('reapplies a theme from settings without confirmation, including when switching package formats',async()=>{
  const {page,webOrigin,errors,call}=await browser();
  await page.goto(webOrigin+'/#/settings');
  const upload=page.locator('input[type=file][aria-label="导入界面主题"]');
  const id='cream-wild-pixel-classic';
  const zip={name:'theme.zip',mimeType:'application/zip',buffer:await bundle('cream')};
  const palette=(accent:string)=>({
    name:'theme.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify({
      id,baseMode:'dark',names:{'zh-CN':'纸张',en:'Paper',ja:'紙'},
      colors:{canvas:'#1c1a24',rail:'#18161f',surface:'#282530',popup:'#302b39',hover:'#35303e',
        selected:'#40364e',line:'#555555',edge:'#777777',ink:'#ffffff',muted:'#cccccc',accent},
    })),
  });
  for(const [file,accent] of [[zip,null],[palette('#ad89d0'),'#ad89d0'],[palette('#aabbcc'),'#aabbcc'],[zip,null]] as const){
    const response=page.waitForResponse(r=>r.url().endsWith('/themes/import')&&r.request().method()==='POST');
    await upload.setInputFiles(file);
    expect((await response).status()).toBe(201);
    const {items}=await call('/themes');
    const imported=items.find((item:{id:string})=>item.id===id);
    expect(imported).toMatchObject({id,mode:file===zip?'light':'dark'});
    await expect.poll(()=>page.locator('html').evaluate(el=>el.style.getPropertyValue('--accent')))
      .toBe(accent??imported.colors.accent);
    expect(await page.getByRole('dialog').count()).toBe(0);
  }
  expect(errors).toEqual([]);
},30000);
