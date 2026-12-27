import {resolve} from 'node:path';
import {expect,it} from 'vitest';
import {browser} from '../fixtures/browser.js';

it.each([['android-arm64',390],['mac-arm64',1240]] as const)('shows only a settings dot and a two-action update sheet on %s',async(platform,width)=>{
  const {page,webOrigin,errors}=await browser([],true,resolve('apps/server/dist/bootstrap'));
  await page.addInitScript(theme=>localStorage.setItem('sr:appearance',JSON.stringify({id:theme})),width<480?'neutral-gray':'warm-white');
  await page.setViewportSize({width,height:780});
  const manual=platform==='mac-arm64';
  const base={version:'0.1.0',platform,installable:true};
  const available={...base,phase:'available',candidate:{manual,id:'1',version:'0.1.1-beta',notes:'## 优化与修复\n- 修复窄屏布局问题。\n- 优化会话加载速度。',
    published:'2026-12-26T02:00:00Z',size:49584982}};
  let state:object=available;
  const actions:string[]=[];
  await page.route('**/api/v1/app-update**',async route=>{
    const request=route.request(),path=new URL(request.url()).pathname;
    if(request.method()==='POST'){
      const action=path.split('/').pop()!;
      actions.push(action);
      if(action==='upgrade')state={...available,phase:'downloading',task:'download',received:200000};
      if(action==='cancel')state=available;
      if(action==='check')state={...base,phase:'current'};
    }
    await route.fulfill({json:{success:true,data:state},headers:{'access-control-allow-origin':webOrigin,'access-control-allow-headers':'content-type'}});
  });
  await page.goto(webOrigin+'/#/settings');
  const tag=page.getByRole('button',{name:'新版本',exact:true});
  await tag.waitFor();
  expect(await page.getByRole('dialog').count()).toBe(0);
  expect(await page.locator('a[href$="/settings"][aria-label*="新版本"]').count()).toBe(1);
  expect(actions).toEqual([]);
  if(process.env.SR_UPDATE_CAPTURE)await page.screenshot({path:process.env.SR_UPDATE_CAPTURE+'/'+platform+'-row.png'});
  await tag.click();
  const dialog=page.getByRole('dialog',{name:'SillyRealms v0.1.1-beta'});
  await dialog.waitFor();
  expect(await dialog.innerText()).not.toContain('0.1.0');
  const action=manual?'下载安装包':'立即升级';
  expect(await dialog.getByRole('button').allTextContents()).toEqual(['稍后',action]);
  expect(await dialog.evaluate(el=>el.scrollWidth<=el.clientWidth)).toBe(true);
  const upgrade=dialog.getByRole('button',{name:action});
  expect(await upgrade.isEnabled()).toBe(true);
  await dialog.evaluate(async el=>{await Promise.all(el.getAnimations().map((a:{finished:Promise<unknown>})=>a.finished));});
  if(process.env.SR_UPDATE_CAPTURE)await page.screenshot({path:process.env.SR_UPDATE_CAPTURE+'/'+platform+'.png'});
  await upgrade.click();
  await dialog.getByRole('progressbar').waitFor();
  await dialog.getByRole('button',{name:'稍后'}).click();
  await dialog.waitFor({state:'hidden'});
  expect(await tag.isVisible()).toBe(true);
  await page.getByRole('button',{name:'检查更新'}).click();
  await page.getByText('已是最新版本').waitFor();
  expect(await tag.count()).toBe(0);
  expect(actions).toEqual(['upgrade','cancel','check']);
  expect(errors).toEqual([]);
},30000);
