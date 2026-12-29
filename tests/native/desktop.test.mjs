import {demo} from '../fixtures/extensions/skill-demo.mjs';
import {test} from 'node:test';
import {setTimeout as delay} from 'node:timers/promises';
import assert from 'node:assert/strict';
import {mkdtemp,rm,realpath} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {createRequire} from 'node:module';
import {_electron} from 'playwright';
import {webOrigin,stageOrigin} from '@sillyrealms/contracts/native';

test('desktop starts without project data, mounts the stage and releases both ports',{timeout:75000},async t=>{
  const data=await realpath(await mkdtemp(join(tmpdir(),"sr-electron-")));
  t.after(()=>rm(data,{recursive:true,force:true}));
  const packaged=process.env.SR_TEST_DESKTOP;
  const electron=packaged??createRequire(resolve('apps/desktop/package.json'))('electron');
  const app=await _electron.launch({executablePath:electron,cwd:data,timeout:20000,
    args:['--user-data-dir='+data,...packaged?[]:[resolve('apps/desktop/dist/app')]]});
  try{
    assert.equal(await app.evaluate(({app})=>app.getName()),'SillyRealms');
    assert.equal(await app.evaluate(({app})=>app.getPath('userData')),data);
    // The launch renderer is a child view of the single business window.
    // Playwright also emits a window event for the temporary splash view.
    const waitForMain=async previous=>{
      const deadline=Date.now()+20000;
      while(Date.now()<deadline){
        const found=app.windows().find(p=>p!==previous&&p.url().startsWith(webOrigin+'/'));
        if(found)return found;
        await delay(50);
      }
      assert.fail('Desktop did not navigate to the local service');
    };
    const page=await waitForMain();
    page.setDefaultTimeout(12000);
    const waitForHandoff=async()=>{
      const until=Date.now()+6000;
      const count=()=>app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows()[0].contentView.children.length);
      while(await count()&&Date.now()<until)await delay(50);
      assert.equal(await count(),0,'Launch view should release the business window');
    };
    await page.waitForSelector('[data-desktop] [data-page-header]');
    await waitForHandoff();
    const toggle=page.locator('[data-sidebar-toggle]');
    assert.equal(await toggle.count(),1);
    if(await page.evaluate(()=>innerWidth>760)){
      const action=await page.locator('.sr-page-actions .sr-button').last().boundingBox();
      assert.ok(action && action.y===8 && action.height===36);
      const trailing=await page.evaluate(()=>innerWidth)-action.x-action.width;
      if(process.platform==='darwin') assert.equal(trailing,8);
      else assert.ok(trailing>8,'Window controls must have their own space');
      assert.equal(await page.locator('#sr-sidebar header [data-sidebar-toggle]').count(),1);
      await toggle.click();
      await page.waitForFunction(()=>document.querySelector('[data-page-header]')?.getBoundingClientRect().left===0);
      // The grid and the title inset animate independently. Wait for both
      // transitions before measuring clearance from the macOS window controls.
      await page.locator('[data-page-header]').evaluate(async header=>{
        const layout=header.closest('[data-desktop]');
        await Promise.all([layout,header].flatMap(el=>el.getAnimations().map(a=>a.finished)));
      });
      const button=await toggle.boundingBox();
      assert.ok(button && button.y>=0 && button.y+button.height<=52);
      if(process.platform==='darwin') assert.ok(button.x>=84,'Window toggle x = '+button.x);
      assert.equal(await toggle.getAttribute('aria-expanded'),'false');
      await toggle.click();
      await page.waitForSelector('#sr-sidebar header [data-sidebar-toggle]');
    }
    await page.locator('.sr-world-card').filter({hasText:'教妹妹开车'}).click();
    await page.locator('[data-world-section=openings]').click();
    await page.locator('[data-action=create-session]').first().click();
    await page.getByRole('dialog').getByText('创建会话',{exact:true}).last().click();
    await page.waitForURL('**/#/sessions/*');
    // The new session route may still contain cached world previews while mounting.
    const frame=page.frameLocator('iframe[title="会话舞台"]');
    await frame.getByLabel('输入消息').fill('明天再来');
    assert.ok(await page.evaluate(()=>!!window.SRDesktopSpeech));
    assert.deepEqual(await app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows().map(w=>w.contentView.children.length)),[0]);
    assert.equal(await frame.locator('body').evaluate(()=>typeof window.SRDesktopLaunch),'undefined');
    assert.equal(await frame.locator('body').evaluate(()=>typeof window.SRDesktopSpeech),'undefined');
    assert.equal((await fetch(webOrigin+'/api/v1/deployment')).status,403);
    assert.equal(await page.evaluate(async()=> (await fetch('/api/v1/worlds')).status),200);
    assert.equal(await frame.locator('body').evaluate(async()=> (await fetch('/api/v1/worlds')).status),404);
    assert.equal((await fetch(webOrigin+'/api/v1/app-update')).status,403);
    assert.equal(await frame.locator('body').evaluate(async()=> (await fetch('/api/v1/app-update')).status),404);
    const update=await page.evaluate(async()=> (await (await fetch('/api/v1/app-update')).json()).data);
    assert.equal(update.version,await app.evaluate(({app})=>app.getVersion()));
    assert.equal(update.platform,await app.evaluate(()=>process.platform==='win32'?'win-x64':'mac-'+process.arch));
    const installed=await page.evaluate(async bytes=>{
      const preview=await fetch('/api/v1/plugins/inspect',{method:'POST',headers:{'content-type':'application/zip'},body:new Uint8Array(bytes)});
      if(!preview.ok)throw Error('inspect '+preview.status);
      const {data:{installId}}=await preview.json();
      const response=await fetch('/api/v1/plugins/install',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({installId})});
      if(!response.ok)throw Error('install '+response.status);
      return (await (await fetch('/api/v1/plugins')).json()).data.items;
    },Array.from(await demo()));
    const plugin=installed.find(p=>p.id==='studio/shop');
    assert.equal(plugin.enabled,false);
    assert.deepEqual(plugin.skills.map(s=>s.name),['menu-pricing','receipt']);
    assert.equal(await app.evaluate(({BrowserWindow})=>{
      const web=BrowserWindow.getAllWindows()[0].webContents;
      return web.session.getPermissionCheckHandler?.()??web.getLastWebPreferences().sandbox;
    }),true);
    if(process.platform==='darwin'){
      // Closing the last macOS window keeps the service alive. Reopen the last trusted route.
      await page.evaluate(()=>{location.hash='/models';});
      await page.waitForURL('**/#/models');
      await app.evaluate(({BrowserWindow,app})=>{
        const window=BrowserWindow.getAllWindows()[0];
        window.destroy();
        app.emit('activate');
      });
      const reopened=await waitForMain(page);
      await reopened.waitForURL('**/#/models',{timeout:12000});
      await reopened.locator('[data-model-workspace]').waitFor({timeout:12000});
      await waitForHandoff();
    }
  }finally{await app.close();}
  for(const url of [webOrigin,stageOrigin])await assert.rejects(fetch(url));
});
