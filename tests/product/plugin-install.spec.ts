import {readFile,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {it,expect,vi} from 'vitest';
import type {Locator} from 'playwright';
import {browser} from '../fixtures/browser.js';
import {releases} from '../fixtures/plugins/github.js';
import {completedPack,installZip,manifest,pack} from '../fixtures/plugins/index.js';

async function checkReview(dialog:Locator,source:'local'|'github',incoming:string,installed?:string){
  const badge=dialog.locator('strong + [data-source='+source+']');
  await badge.waitFor();
  const disclaimer=dialog.locator('section');
  expect(await disclaimer.count()).toBe(1);
  expect(await disclaimer.locator('p').count()).toBe(installed?2:3);
  expect(await disclaimer.evaluate(el=>el.ownerDocument.defaultView!.getComputedStyle(el).backgroundColor)).not.toBe('rgba(0, 0, 0, 0)');
  expect(await dialog.locator('[data-source]').count()).toBe(1);
  expect(await dialog.locator('dd [data-source]').count()).toBe(0);
  const versions=[...installed?['v'+installed]:[],'v'+incoming];
  expect((await dialog.locator('dd').allTextContents()).slice(0,versions.length)).toEqual(versions);
  const position=await badge.evaluate(el=>{
    const title=el.previousElementSibling!.getBoundingClientRect(),tag=el.getBoundingClientRect();
    return {gap:tag.left-title.right,offset:Math.abs((tag.top+tag.bottom-title.top-title.bottom)/2)};
  });
  expect(position.gap).toBeGreaterThan(0);
  expect(position.offset).toBeLessThan(1);
}

it('opens the GitHub review before publication, preserves the selected target, and confirms an upgrade',async()=>{
  const {state,url,requests}=releases('sillyrealms/vn');
  state.fullName='SillyRealms/VN';
  const {page,webOrigin,call,errors}=await browser([],resolve('apps/server/dist/bootstrap'));
  await page.goto(webOrigin+'/#/plugins');
  const initial=(await call('/plugins')).items.length;
  const dialog=page.getByRole('dialog');
  const install=page.getByRole('button',{name:'安装插件',exact:true});
  await install.click();
  const address=dialog.getByLabel('仓库地址');
  const current=async()=>(await call('/plugins')).items.find((item:{id:string})=>item.id===state.id);
  const confirmOverwrite=async()=>{
    await dialog.getByText('免责声明',{exact:true}).waitFor();
    const before=await current();
    await dialog.getByRole('button',{name:'确认重装'}).click();
    await dialog.waitFor({state:'detached'});
    const after=await current();
    expect(after).toMatchObject({version:before.version,source:before.source});
    expect(after.installationRevision).not.toBe(before.installationRevision);
  };
  const review=async(installed?:string)=>{
    expect(await dialog.locator('dt').allTextContents()).toEqual([
      ...installed?['当前版本']:[],'版本','插件能力','说明',
    ]);
    await checkReview(dialog,'github',state.version,installed);
    await dialog.getByText('免责声明',{exact:true}).waitFor();
    expect(await dialog.getByText('安装完成后，插件将自动启用。',{exact:true}).count()).toBe(installed?0:1);
    await dialog.getByText(/SillyRealms .*损失承担责任/).waitFor();
    expect(await dialog.locator('dd [data-kind]').count()).toBe(0);
    expect(await dialog.locator('dd').nth(installed?2:1).textContent()).toBe('暂无');
    expect(await dialog.getByText(state.sha256.slice(0,12),{exact:false}).count()).toBe(0);
  };
  const shot=async(name:string)=>{
    if(process.env.SR_INSTALL_SHOTS)await page.screenshot({animations:'disabled',path:process.env.SR_INSTALL_SHOTS+'/'+name+'.png'});
  };
  await address.fill(url);
  state.code=404;
  await dialog.getByRole('button',{name:'下一步'}).click();
  await dialog.getByText('该仓库没有正式 Release。').waitFor();
  expect(await address.inputValue()).toBe(url);
  await shot('rejected');
  state.code=200;
  state.assetCount=0;
  await dialog.getByRole('button',{name:'下一步'}).click();
  await dialog.getByRole('alert').filter({hasText:'最新正式 Release 缺少符合要求的插件 ZIP 附件'}).waitFor();
  expect(await address.inputValue()).toBe(url);
  state.assetCount=1;
  state.id='someone/vn';
  await dialog.getByRole('button',{name:'下一步'}).click();
  await dialog.getByText('插件 ID 必须与 GitHub 仓库全名的小写形式一致。').waitFor();
  expect(await address.inputValue()).toBe(url);
  await shot('identity');
  state.id=state.repo;
  await address.fill(url+'/');
  await shot('github');
  let allowCheck!:()=>void,allowDownload!:()=>void;
  const check=new Promise<void>(resolve=>{allowCheck=resolve;});
  const download=new Promise<void>(resolve=>{allowDownload=resolve;});
  state.delay=()=>check;
  state.beforeDownload=()=>download;
  await dialog.getByRole('button',{name:'下一步'}).click();
  try{
    await dialog.getByRole('status').filter({hasText:'正在检查 GitHub 版本…'}).waitFor();
    allowCheck();
    await dialog.getByText('正在下载插件包…',{exact:true}).waitFor();
    await shot('downloading');
  }finally{
    allowCheck();allowDownload();
    state.delay=undefined;state.beforeDownload=undefined;
  }
  await dialog.getByText('免责声明',{exact:true}).waitFor();
  await dialog.getByText(state.notes).waitFor();
  expect((await call('/plugins')).items).toHaveLength(initial);
  expect(await dialog.locator('button:focus').count()).toBe(0);
  await review();
  await shot('retry');
  const network=requests.length;
  await dialog.getByRole('button',{name:'确认安装'}).click();
  // A preinstalled plugin already has an uninstall button. Wait for this installation's own detail.
  await page.waitForURL(webOrigin+'/#/plugins/'+state.id);
  await dialog.waitFor({state:'detached'});
  const uninstall=page.getByRole('button',{name:'卸载插件',exact:true});
  const update=page.getByRole('button',{name:'发现新版本 v1.1.0',exact:true});
  const reinstall=page.getByRole('button',{name:'重新安装',exact:true});
  await uninstall.waitFor();
  expect(await page.locator('#plugin-enabled').isChecked()).toBe(true);
  await page.getByText('SHA256 '+state.sha256.slice(0,12),{exact:true}).waitFor();
  expect(await reinstall.count()).toBe(0);
  expect(await update.count()).toBe(0);
  expect(requests).toHaveLength(network);
  await page.reload();
  await uninstall.waitFor();
  expect(await reinstall.count()).toBe(0);
  expect(await update.count()).toBe(0);
  expect(requests).toHaveLength(network);
  state.version='1.1.0';state.assetId++;state.releaseId++;state.notes='<img src="https://untrusted.example"> Fixes';
  // Simulate the cached startup notification. The update itself uses the real bound installer.
  const catalog=await call('/plugins');
  const installed=catalog.items.find((item:{id:string})=>item.id===state.id);
  installed.newRelease={version:state.version,checkedAt:Date.now()};
  await page.route('**/api/v1/plugins',route=>route.fulfill({json:{success:true,data:catalog}}),{times:1});
  await page.reload();
  await update.waitFor();
  expect(await page.getByRole('button',{name:'更新',exact:true}).count()).toBe(0);
  expect(await reinstall.count()).toBe(0);
  expect(await update.textContent()).toBe('v1.1.0');
  expect(await update.getAttribute('aria-haspopup')).toBe('dialog');
  await update.locator('svg').click();
  await dialog.getByText(state.notes).waitFor();
  expect(await dialog.locator('img').count()).toBe(0);
  await review('1.0.0');
  await shot('upgrade');
  await dialog.getByRole('button',{name:'确认升级'}).click();
  await page.getByText('1.1.0',{exact:true}).waitFor();
  expect(await current()).toMatchObject({source:'github',version:'1.1.0'});
  expect(await update.count()).toBe(0);
  expect(await reinstall.count()).toBe(0);
  state.notes='修正设置页的说明。';
  await install.click();
  await address.fill(url);
  await dialog.getByRole('button',{name:'下一步'}).click();
  await dialog.getByText(state.notes).waitFor();
  await review('1.1.0');
  await shot('reinstall');
  await confirmOverwrite();
  state.version='1.0.0';state.assetId++;state.releaseId++;
  await install.click();
  await address.fill(url);
  await dialog.getByRole('button',{name:'下一步'}).click();
  await dialog.getByText('确认降级').waitFor();
  await review('1.1.0');
  await shot('downgrade');
  await dialog.getByRole('button',{name:'确认降级'}).click();
  await dialog.waitFor({state:'detached'});
  expect(await current()).toMatchObject({source:'github',version:'1.0.0'});
  await install.click();
  await dialog.getByRole('button',{name:'本地 ZIP'}).click();
  const {id,name,specVersion}=state.manifest();
  const upload=async(version:string)=>{
    const buffer=await pack({id,name,specVersion,version,runtime:manifest.runtime});
    await dialog.locator('input[type=file]').setInputFiles({name:'memory.zip',mimeType:'application/zip',buffer});
    await dialog.getByRole('button',{name:'下一步'}).click();
  };
  await upload('0.9.0-beta.1');
  await dialog.getByRole('button',{name:'确认换源覆盖'}).waitFor();
  expect(await dialog.locator('dt').allTextContents()).toEqual(['当前版本','版本','插件能力']);
  await checkReview(dialog,'local','0.9.0-beta.1','1.0.0');
  expect(await dialog.getByText('memory.zip').count()).toBe(0);
  expect(await dialog.getByText(/SillyRealms\/VN/).count()).toBe(0);
  expect(await dialog.locator('[data-source=github]').count()).toBe(0);
  expect(await dialog.locator('dd [data-kind]').allTextContents()).toEqual(['模板变量','动态上下文','工具','Hook']);
  expect(await dialog.getByText(/新增能力|移除的能力|设置页|note|agentFinished/).count()).toBe(0);
  await shot('replace');
  await dialog.getByRole('button',{name:'确认换源覆盖'}).click();
  await page.locator('header h2 + [data-source=local]').waitFor();
  expect(await page.getByRole('button',{name:'选择新版 ZIP'}).count()).toBe(0);
  expect(await current()).toMatchObject({source:'local',version:'0.9.0-beta.1'});
  expect(await reinstall.count()).toBe(0);
  await install.click();
  await dialog.getByRole('button',{name:'本地 ZIP'}).click();
  await upload('0.9.0-beta.1');
  await checkReview(dialog,'local','0.9.0-beta.1','0.9.0-beta.1');
  await confirmOverwrite();
  await install.click();
  await dialog.getByRole('button',{name:'本地 ZIP'}).click();
  await upload('1.2.0');
  await checkReview(dialog,'local','1.2.0','0.9.0-beta.1');
  await dialog.getByRole('button',{name:'确认升级'}).click();
  await page.getByText('1.2.0',{exact:true}).waitFor();
  expect(await current()).toMatchObject({source:'local',version:'1.2.0'});
  expect(errors).toEqual([]);
},30000);

it('offers a compatible GitHub upgrade for a 0.2 installation without rewriting it before confirmation',async()=>{
  const {state,url,downloads}=releases('demo/legacy');
  const {page,webOrigin,call,options,server,restart,errors}=await browser([]);
  const path='/plugins/'+state.id;
  const {installId}=await call('/plugins/inspect','POST',{url});
  await call('/plugins/install','POST',{installId});
  const key={scope:'settings',scopeId:'',key:'theme'};
  await call(path+'/data/set','POST',{...key,value:'night'});
  await server.close();

  // Reproduce an existing workspace without teaching the current installer to accept old packages.
  const file=resolve(options.dataRoot,'plugins',state.id,state.version,'manifest.json');
  const legacy=JSON.stringify({...state.manifest(),specVersion:'0.2'});
  await writeFile(file,legacy);
  const previous={sha256:state.sha256,assetId:String(state.assetId),releaseId:String(state.releaseId)};
  state.version='1.1.0';state.assetId++;state.releaseId++;
  downloads.length=0;
  const fresh=await restart();
  const current=async()=>(await fresh.call('/plugins')).items[0];
  await page.goto(webOrigin+'/#'+path);
  const warning=page.getByRole('alert').filter({hasText:'插件协议不兼容。请安装使用 0.4 协议的新版插件。'});
  await warning.waitFor();
  const update=page.getByRole('button',{name:'发现新版本 v1.1.0',exact:true});
  expect(await update.count()).toBe(0);
  await page.getByRole('button',{name:'检查更新'}).click();
  await page.getByText('已检查 1 个插件，1 个有新版本。',{exact:true}).waitFor();
  await update.waitFor();
  expect(await page.getByRole('switch').count()).toBe(0);
  expect(await page.getByRole('button',{name:'重试'}).count()).toBe(0);
  expect(downloads).toHaveLength(0);
  const before=await current();
  expect(before).toMatchObject({id:state.id,source:'github',version:'1.0.0',enabled:true,github:previous,
    error:'PLUGIN_SPEC_UNSUPPORTED',manifest:null,instanceId:null,newRelease:{version:state.version,checkedAt:expect.any(Number)}});
  expect(await readFile(file,'utf8')).toBe(legacy);

  await update.click();
  const dialog=page.getByRole('dialog');
  const confirm=dialog.getByRole('button',{name:'确认升级'});
  await confirm.waitFor();
  await checkReview(dialog,'github',state.version,before.version);
  expect(downloads).toHaveLength(1);
  expect(await current()).toEqual(before);
  expect(await readFile(file,'utf8')).toBe(legacy);
  await confirm.click();
  await dialog.waitFor({state:'detached'});
  await page.locator('#plugin-enabled').waitFor();
  expect(await page.locator('#plugin-enabled').isChecked()).toBe(true);
  expect(await warning.count()).toBe(0);
  expect(await update.count()).toBe(0);
  const after=await current();
  expect(after).toMatchObject({id:state.id,source:'github',version:state.version,
    github:{sha256:state.sha256,assetId:String(state.assetId),releaseId:String(state.releaseId)},
    enabled:true,error:null,manifest:{specVersion:'0.4'},instanceId:expect.any(String)});
  expect(after.newRelease).toBeUndefined();
  expect(await fresh.call(path+'/data/get','POST',key)).toMatchObject({value:'night'});
  expect(errors).toEqual([]);
},30000);

it('shows only the highlighted disclaimer for completion hooks',async()=>{
  const {page,webOrigin}=await browser([]);
  await page.goto(webOrigin+'/#/plugins');
  await page.getByRole('button',{name:'安装插件',exact:true}).click();
  const dialog=page.getByRole('dialog');
  await dialog.getByRole('button',{name:'本地 ZIP'}).click();
  const buffer=await completedPack('demo/events','');
  await dialog.locator('input[type=file]').setInputFiles({name:'events.zip',mimeType:'application/zip',buffer});
  await dialog.getByRole('button',{name:'下一步'}).click();
  await dialog.getByText('免责声明',{exact:true}).waitFor();
  expect(await dialog.locator('dt').allTextContents()).toEqual(['版本','插件能力']);
  expect(await dialog.locator('dd [data-kind]').allTextContents()).toEqual(['Hook']);
  expect(await dialog.locator('section p').allTextContents().then(rows=>rows.map(row=>row.trim()))).toEqual([
    '安装完成后，插件将自动启用。',
    '第三方插件可能存在安全隐患及不可预期的副作用，包括但不限于数据泄露、数据损坏及额外的模型调用费用。',
    '请在安装前确认插件来源可信。SillyRealms 不对第三方插件的安全性及可靠性作出保证，亦不对使用第三方插件造成的损失承担责任。',
  ]);
},20000);

it('checks plugins once from two windows without disturbing a settings draft and reports failures',async()=>{
  const {state,url,requests}=releases();
  const {page,webOrigin,call,frame,errors,running}=await browser([]);
  const {installId}=await call('/plugins/inspect','POST',{url});
  await call('/plugins/install','POST',{installId});
  await installZip(call,await pack({specVersion:'0.4',id:'demo/local',name:'Local',version:'1.0.0',pages:manifest.pages},'',
    {'components/Setting.tsx':'export default ()=> <input aria-label="draft"/>;'}));
  await page.goto(webOrigin+'/#/plugins/demo/local/settings');
  const draft=frame.getByLabel('draft');
  await draft.fill('not saved');
  const view=await page.locator('iframe').getAttribute('src');
  const other=await page.context().newPage();
  other.setDefaultTimeout(9000);
  await other.goto(webOrigin+'/#/plugins/'+state.id);
  await other.getByText('SHA256 '+state.sha256.slice(0,12),{exact:true}).waitFor();
  const check=page.getByRole('button',{name:'检查更新'});
  const second=other.getByRole('button',{name:'检查更新'});
  let resume!:()=>void;
  const wait=new Promise<void>(resolve=>{resume=resolve;});
  state.delay=()=>wait;
  state.version='1.1.0';
  requests.length=0;
  const local=vi.spyOn(running,'fetch');
  try{
    await check.press('Enter');
    await page.locator('[data-page-header] button[aria-busy="true"]').waitFor();
    expect(await check.isDisabled()).toBe(true);
    await expect.poll(()=>requests.length).toBe(1);
    await second.click();
    await other.locator('[data-page-header] button[aria-busy="true"]').waitFor();
    await expect.poll(()=>local.mock.calls.filter(([req])=>req.method==='POST'&&req.url.endsWith('/plugins/updates/check')&&req.bodyUsed).length).toBe(2);
  }finally{resume();state.delay=undefined;local.mockRestore();}
  for(const tab of [page,other])await tab.getByText('已检查 1 个插件，1 个有新版本。',{exact:true}).waitFor();
  expect(requests).toEqual(['https://api.github.com/repos/'+state.repo+'/releases/latest']);
  const release=other.getByRole('button',{name:'发现新版本 v1.1.0'});
  await release.waitFor();
  expect(await page.locator('iframe').getAttribute('src')).toBe(view);
  expect(await draft.inputValue()).toBe('not saved');
  state.code=503;
  await check.click();
  await page.getByRole('alert').filter({hasText:'已检查 0 个插件，0 个有新版本。失败 1 个，跳过 0 个。'}).waitFor();
  expect(await release.isVisible()).toBe(true);
  expect(await draft.inputValue()).toBe('not saved');
  expect(errors).toEqual([]);
},30000);

it('reads the local retry deadline after a throttled GitHub preview and still accepts local ZIPs',async()=>{
  const {state,url}=releases();
  const {page,webOrigin,call,requests,errors}=await browser([]);
  state.code=429;
  await page.goto(webOrigin+'/#/plugins');
  await page.getByText('暂无插件',{exact:true}).waitFor();
  expect(await page.getByRole('button',{name:'检查更新'}).isDisabled()).toBe(true);
  await page.getByRole('button',{name:'安装插件',exact:true}).click();
  const dialog=page.getByRole('dialog');
  await dialog.getByLabel('仓库地址').fill(url);
  const next=dialog.getByRole('button',{name:'下一步'});
  const before=requests.filter(r=>r.path==='/plugins').length;
  await next.click();
  await dialog.getByRole('alert').filter({hasText:/GitHub 请求受限，.*后可重试/}).waitFor();
  const {retryAt}=await call('/plugins');
  const retry=await page.evaluate(at=>new Date(at).toLocaleString('zh-CN',{dateStyle:'short',timeStyle:'medium'}),retryAt);
  expect(await dialog.getByRole('alert').innerText()).toContain(retry);
  expect(requests.filter(r=>r.path==='/plugins').length).toBeGreaterThan(before);
  expect(await next.isDisabled()).toBe(true);
  if(process.env.SR_INSTALL_SHOTS)await page.screenshot({animations:'disabled',path:process.env.SR_INSTALL_SHOTS+'/rate.png'});
  await dialog.getByRole('button',{name:'本地 ZIP'}).click();
  await dialog.locator('input[type=file]').setInputFiles({name:'demo.zip',mimeType:'application/zip',buffer:await pack()});
  await next.click();
  await dialog.getByText('免责声明',{exact:true}).waitFor();
  expect(errors).toEqual([]);
},20000);

it('shows a release hint and waits for the user before checking compatibility',async()=>{
  const {page,webOrigin,errors,requests}=await browser([],resolve('apps/server/dist/bootstrap'));
  const row={id:'demo/memory',name:'Memory',source:'github',enabled:true,version:'1.2.0',skills:[],agents:[],
    github:{repository:'demo/memory',commit:'a'.repeat(40)},newRelease:{version:'1.3.0',checkedAt:Date.now()}};
  await page.route('**/api/v1/plugins/updates',route=>route.fulfill({contentType:'text/event-stream',
    body:'event: updates\ndata: {"count":1}\n\n'}));
  await page.route('**/api/v1/plugins',route=>route.fulfill({json:{success:true,data:{items:[row]}}}));
  await page.goto(webOrigin+'/#/plugins');
  const badge=page.locator('header h2 + [data-source=github] + button');
  await badge.waitFor();
  expect(await badge.getAttribute('aria-label')).toBe('发现新版本 v1.3.0');
  await page.getByText(/安装前将检查兼容性。 上次检查/).waitFor();
  await page.getByText('aaaaaaaa',{exact:true}).waitFor();
  expect(await page.getByText('v1.3.0',{exact:true}).count()).toBe(1);
  expect(await page.locator('[data-plugin-list]').innerText()).not.toContain('v1.3.0');
  expect(await page.getByLabel('1 个插件可更新').count()).toBe(0);
  expect(await page.locator('dt').allTextContents()).toEqual(['发布者','版本','GitHub 仓库','插件能力','启用插件']);
  expect(await page.getByRole('dialog').count()).toBe(0);
  if(process.env.SR_INSTALL_SHOTS)await page.screenshot({animations:'disabled',path:process.env.SR_INSTALL_SHOTS+'/update.png'});
  Reflect.deleteProperty(row,'newRelease');
  await page.reload();
  await page.getByRole('button',{name:'卸载插件'}).waitFor();
  expect(await badge.count()).toBe(0);
  expect(await page.getByText(/上次检查|正式发行|更新说明|已是最新/).count()).toBe(0);
  expect(requests.filter(r=>r.path.startsWith('/plugins/'+row.id+'/'))).toEqual([]);
  expect(errors).toEqual([]);
},30000);

it.each([
  {locale:'en',width:390,theme:'neutral-gray',install:'Install plugin',zip:'Local ZIP',next:'Next'},
  {locale:'ja',width:340,theme:'warm-white',install:'プラグインをインストール',zip:'ローカル ZIP',next:'次へ'},
])('keeps the version action and installer usable at $width px in $locale',async({locale,width,theme,install,zip,next})=>{
  const {page,webOrigin,call,requests,errors}=await browser([],resolve('apps/server/dist/bootstrap'));
  await call('/app-settings','PATCH',{locale});
  await page.setViewportSize({width,height:800});
  await page.addInitScript(id=>localStorage.setItem('sr:appearance',JSON.stringify({id})),theme);
  const id='owner/'+('a'.repeat(85));
  const plugin={id,name:'Memory'.repeat(32),source:'github',enabled:false,version:'1.2.0',skills:[],agents:[],
    github:{repository:id,commit:'a'.repeat(40)},newRelease:{version:'1.3.0',checkedAt:Date.now()}};
  await page.route('**/api/v1/plugins',route=>route.fulfill({json:{success:true,data:{items:[plugin]}}}));
  await page.goto(webOrigin+'/#/plugins');
  await page.locator('[data-plugin-list] a').click();
  const badge=page.locator('header [data-source=github] + button');
  await badge.waitFor();
  expect(await badge.textContent()).toBe('v1.3.0');
  expect(await badge.evaluate(el=>{
    const rect=el.getBoundingClientRect();
    const center=rect.x+rect.width/2;
    return rect.height>=24&&el.scrollWidth<=el.clientWidth&&
      [-18,18].every(dy=>el.contains(el.ownerDocument.elementFromPoint(center,rect.y+rect.height/2+dy)));
  })).toBe(true);
  expect(await page.locator('header:has(h2)').evaluate(el=>el.scrollWidth<=el.clientWidth)).toBe(true);
  if(process.env.SR_INSTALL_SHOTS)await page.screenshot({animations:'disabled',path:process.env.SR_INSTALL_SHOTS+'/update-'+locale+'.png'});
  expect(await page.locator('main').evaluate(el=>el.scrollWidth<=el.clientWidth)).toBe(true);
  await page.getByRole('button',{name:install,exact:true}).click();
  const dialog=page.getByRole('dialog');
  await dialog.getByRole('button',{name:zip}).click();
  await expect.poll(()=>dialog.evaluate(el=>el.ownerDocument.defaultView!.getComputedStyle(el).opacity)).toBe('1');
  expect(await dialog.evaluate(el=>el.scrollWidth<=el.clientWidth)).toBe(true);
  if(process.env.SR_INSTALL_SHOTS)await page.screenshot({animations:'disabled',path:process.env.SR_INSTALL_SHOTS+'/zip-'+locale+'.png'});
  await page.keyboard.press('Escape');
  await dialog.waitFor({state:'detached'});
  expect(requests.some(r=>r.path.includes('inspect')||r.path.includes('updates/check'))).toBe(false);
  await page.getByRole('button',{name:install,exact:true}).click();
  await dialog.getByRole('button',{name:zip}).click();
  const buffer=await pack({...manifest,name:plugin.name});
  await dialog.locator('input[type=file]').setInputFiles({name:'release.zip',mimeType:'application/zip',buffer});
  await dialog.getByRole('button',{name:next,exact:true}).click();
  await checkReview(dialog,'local',manifest.version);
  await dialog.getByText(locale==='en'?'Disclaimer':'免責事項',{exact:true}).waitFor();
  await dialog.getByText(locale==='en'?/enabled automatically/:/自動的に有効/).waitFor();
  const liability=dialog.getByText(locale==='en'?/accepts no liability/:/責任を負いません/);
  await dialog.locator('[data-modal-body]').evaluate(body=>body.scrollTop=body.scrollHeight);
  const text=await liability.boundingBox(),footer=await dialog.locator('footer').boundingBox();
  expect(text!.y+text!.height).toBeLessThan(footer!.y);
  expect(await dialog.getByTitle(plugin.name).evaluate(el=>el.scrollWidth>el.clientWidth)).toBe(true);
  expect(await dialog.evaluate(el=>el.scrollWidth<=el.clientWidth)).toBe(true);
  if(process.env.SR_INSTALL_SHOTS)await page.screenshot({animations:'disabled',path:process.env.SR_INSTALL_SHOTS+'/review-'+locale+'.png'});
  await page.keyboard.press('Escape');
  await dialog.waitFor({state:'detached'});
  expect(errors).toEqual([]);
},30000);

it('keeps removal available for a GitHub installation without a valid repository binding',async()=>{
  const {page,webOrigin,errors,requests}=await browser([],resolve('apps/server/dist/bootstrap'));
  const plugin={id:'demo/legacy',source:'github',version:'1.0.0',enabled:true,installationRevision:'6ad10714-8454-4e7a-8009-c64e90a4ec26',
    error:'GITHUB_PLUGIN_ID_MISMATCH',instanceId:null,manifest:null,skills:[],agents:[]};
  await page.route('**/api/v1/plugins',route=>route.fulfill({json:{success:true,data:{items:[plugin]}}}));
  await page.goto(webOrigin+'/#/plugins/'+plugin.id);
  await page.getByRole('alert').filter({hasText:'插件 ID 必须与 GitHub 仓库全名的小写形式一致。'}).waitFor();
  expect(await page.getByRole('button',{name:'检查更新'}).isDisabled()).toBe(true);
  expect(await page.getByRole('button',{name:/重新安装|选择新版 ZIP|重试/}).count()).toBe(0);
  expect(await page.getByRole('switch').count()).toBe(0);
  if(process.env.SR_INSTALL_SHOTS)await page.screenshot({animations:'disabled',path:process.env.SR_INSTALL_SHOTS+'/legacy.png'});
  await page.getByRole('button',{name:'卸载插件',exact:true}).click();
  const dialog=page.getByRole('dialog');
  await dialog.getByText('卸载插件「demo/legacy」？').waitFor();
  await dialog.getByRole('button',{name:'取消'}).click();
  await dialog.waitFor({state:'detached'});
  expect(requests.some(r=>r.path.startsWith('/plugins/'+plugin.id+'/'))).toBe(false);
  expect(errors).toEqual([]);
},30000);
