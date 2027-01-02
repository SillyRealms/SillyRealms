import {expect,it} from 'vitest';
import {browser} from '../fixtures/browser.js';
import {installZip,pack} from '../fixtures/plugins/index.js';

const id='demo/pages',path='/plugins/'+id,home='components/pages/Home.tsx',settings='components/Setting.tsx';
const manifest={id,name:'页面示例',version:'1.0.0',specVersion:'0.4',pinned:true,pages:{home,settings},
  icon:'assets/icon.svg',locales:{en:'locales/en.json'}};
const input=`import {useSRLocale,useSRPlugin} from '@sillyrealms/sdk';
  import {useState,useEffect} from 'react';
  export default function Home(){
    const locale=useSRLocale(),{pluginData}=useSRPlugin();
    const [text,set]=useState('initial');
    useEffect(()=>set('ready'),[pluginData]);
    return <div><p>{locale}</p><input aria-label="draft" value={text} onChange={e=>set(e.target.value)}/></div>
  }`;
const files={[home]:input,[settings]:'export default ()=> <button>settings body</button>;',
  'assets/icon.svg':'<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16"><circle cx="8" cy="8" r="6"/></svg>',
  'locales/en.json':'{"name":"My pages"}'};
it('uses the shared controlled picker in a settings frame with pointer and keyboard navigation',async()=>{
  const {page,frame,webOrigin,call,errors}=await browser([]);
  const picker=`import {SR} from '@sillyrealms/sdk';
    import {useState} from 'react';
    export default function Settings(){
      const [value,set]=useState('');
      return <div style={{overflow:'hidden',padding:'12px'}}>
        <SR.Select aria-label="Choice" value={value} onValueChange={set}>
          <option value="">Default</option>
          <option value="old" disabled>Unavailable</option>
          <option value="other">Other</option>
        </SR.Select>
        <output>{value||'default'}</output>
        <button>Outside</button>
      </div>;
    }`;
  await installZip(call,await pack(manifest,'',{...files,[settings]:picker}));
  await page.goto(webOrigin+'/#'+path+'/settings');
  const trigger=frame.getByRole('combobox',{name:'Choice'}),menu=frame.getByRole('listbox');
  await trigger.click();
  await menu.waitFor();
  expect(await frame.locator('select').count()).toBe(0);
  expect(await menu.getByRole('option',{selected:true}).innerText()).toBe('Default');
  await menu.getByText('Other').click();
  expect(await frame.locator('output').innerText()).toBe('other');
  await trigger.press('Enter');
  await trigger.press('ArrowUp');
  await trigger.press('Enter');
  expect(await frame.locator('output').innerText()).toBe('default');
  await page.setViewportSize({width:390,height:760});
  await trigger.press('Enter');
  await menu.waitFor();
  expect(await menu.evaluate(el=>el.getBoundingClientRect().right<=el.ownerDocument.documentElement.clientWidth)).toBe(true);
  await trigger.press('Escape');
  await menu.waitFor({state:'hidden'});
  expect(await trigger.getAttribute('aria-expanded')).toBe('false');
  expect(errors).toEqual([]);
},20000);

it('keeps the same home frame across pin, theme, locale and unrelated changes, retiring it on replacement, disable and uninstall',async()=>{
  const {page,frame,call,webOrigin,stageOrigin,errors,requests}=await browser([]);
  await installZip(call,await pack(manifest,'',files));
  await page.goto(webOrigin+'/#/worlds');
  const nav=page.locator('#sr-sidebar a[data-plugin="'+id+'"]');
  await nav.waitFor();
  expect(await nav.getAttribute('href')).toBe('#'+path+'/home');
  expect(requests.some(r=>r.path==='/plugins')).toBe(false);
  await expect.poll(()=>nav.locator('img').evaluateAll(images=>images.some(el=>Reflect.get(el,'naturalWidth')>0))).toBe(true);
  await nav.click();
  const draft=frame.getByLabel('draft');
  await draft.fill('unsaved');
  const source=await page.locator('iframe').getAttribute('src');
  expect(new URL(source!).origin).toBe(stageOrigin);
  expect(await frame.locator('html').getAttribute('data-layout')).toBe('fill');
  expect(await frame.locator('html').getAttribute('data-surface')).toBe('plugin');
  const other=await page.context().newPage();
  other.setDefaultTimeout(9000);
  await other.goto(webOrigin+'/#'+path);
  await other.locator('#plugin-pin').click();
  await nav.waitFor({state:'detached'});
  await other.locator('#plugin-pin').click();
  await nav.waitFor();
  await other.goto(webOrigin+'/#/settings');
  await other.getByLabel('主题',{exact:true}).first().click();
  await other.locator('[data-option="warm-white"]').click();
  await expect.poll(()=>frame.locator('html').getAttribute('data-theme-id')).toBe('warm-white');
  await other.getByLabel('语言 / Language',{exact:true}).first().click();
  await other.locator('[data-option="en"]').click();
  await frame.getByText('en',{exact:true}).waitFor();
  expect(await nav.innerText()).toBe('My pages');
  await installZip(call,await pack({...manifest,id:'demo/other'},'',files));
  await page.locator('#sr-sidebar [data-plugin="demo/other"]').waitFor();
  expect(await draft.inputValue()).toBe('unsaved');
  expect(await page.locator('iframe').getAttribute('src')).toBe(source);
  await installZip(call,await pack(manifest,'',files));
  await expect.poll(()=>draft.inputValue()).toBe('ready');
  expect(await page.locator('iframe').getAttribute('src')).not.toBe(source);
  await other.goto(webOrigin+'/#'+path);
  await other.locator('#plugin-enabled').click();
  await page.waitForURL(webOrigin+'/#'+path);
  await nav.waitFor({state:'detached'});
  await other.locator('#plugin-enabled').click();
  await nav.click();
  await draft.waitFor();
  const {installationRevision}=(await call('/plugins')).items.find((row:{id:string})=>row.id===id);
  await call(path+'/uninstall','POST',{installationRevision,deleteData:false});
  await page.waitForURL(webOrigin+'/#/plugins');
  expect(await page.locator('iframe').count()).toBe(0);
  expect(errors).toEqual([]);
},40000);

it('recovers locally from a page request failure and a frame navigation, switching layouts on every visit',async()=>{
  const {page,frame,call,webOrigin}=await browser([]);
  await installZip(call,await pack(manifest,'',files));
  await page.route('**/pages/home',route=>route.fulfill({status:500,json:{success:false,errorCode:'PAGE_LOAD_TEST'}}),{times:1});
  await page.goto(webOrigin+'/#'+path+'/home');
  await page.getByText('查看错误详情').click();
  await page.getByText('PAGE_LOAD_TEST',{exact:false}).waitFor();
  await page.evaluate("Object.defineProperty(navigator,'clipboard',{value:{writeText:async text=>{window.copied=text}}})");
  await page.getByText('复制错误详情',{exact:true}).click();
  await page.getByText('已复制错误详情',{exact:true}).waitFor();
  expect(await page.evaluate('window.copied')).toBe(id+'\nhome\nPAGE_LOAD_TEST');
  await page.getByText('重新加载',{exact:true}).click();
  await frame.getByLabel('draft').waitFor();
  await page.locator('iframe').evaluate(el=>{el.setAttribute('src','about:blank');});
  await page.getByText('返回插件管理').click();
  for(let i=0;i<2;i++){
    await page.getByRole('button',{name:'插件设置',exact:true}).click();
    await frame.getByText('settings body').waitFor();
    expect(await frame.locator('html').getAttribute('data-layout')).toBe('autoHeight');
    await page.getByRole('button',{name:'打开主页'}).click();
    await frame.getByLabel('draft').waitFor();
    expect(await page.locator('iframe').count()).toBe(1);
    await page.getByRole('button',{name:'插件管理',exact:true}).click();
  }
},35000);

it.each([['render','export default function Home(){throw Error("render-test")}'],
  ['compile',"import {unknownHook} from '@sillyrealms/sdk';export default unknownHook;"]])('isolates a %s failure from settings, active status and pin',async(phase,code)=>{
  const {page,frame,call,webOrigin}=await browser([]);
  await installZip(call,await pack(manifest,'',{...files,[home]:code!}));
  await page.goto(webOrigin+'/#'+path+'/home');
  await page.getByText('查看错误详情').click();
  await page.locator('details pre').filter({hasText:phase!}).waitFor();
  await page.getByText('返回插件管理').click();
  await page.getByRole('button',{name:'插件设置',exact:true}).click();
  await frame.getByText('settings body').waitFor();
  expect((await call('/plugins/navigation')).items).toMatchObject([{id,page:'home'}]);
},20000);

it('times out an unresponsive Frame after the handshake and lets the Host reload it',async()=>{
  const {page,webOrigin,call,frame}=await browser([]);
  await installZip(call,await pack(manifest,'',files));
  await page.route('**/frame.html*',route=>route.fulfill({contentType:'text/html',body:`<script>
    const {port1,port2}=new MessageChannel();
    window.keep=port1;
    parent.postMessage({type:'sr-frame-ready',version:16,nonce:location.hash.slice(1)},
      new URLSearchParams(location.search).get('host'),[port2]);
  </script>`}),{times:1});
  await page.goto(webOrigin+'/#'+path+'/home');
  await page.getByText('查看错误详情').click({timeout:21000});
  await page.locator('details pre').filter({hasText:'FRAME_TIMEOUT'}).waitFor();
  await page.getByText('重新加载',{exact:true}).click();
  await frame.getByLabel('draft').waitFor();
},35000);

it('hides a saved pin until the home page returns and keeps settings in management',async()=>{
  const {page,frame,call,webOrigin,errors}=await browser([]);
  await installZip(call,await pack(manifest,'',files));
  await page.goto(webOrigin+'/#'+path+'/home');
  await frame.getByLabel('draft').waitFor();
  const nav=page.locator('#sr-sidebar [data-plugin="'+id+'"]');
  await nav.waitFor();
  await installZip(call,await pack({id,name:manifest.name,specVersion:'0.4',version:'1.1.0'},'',{
    'skills/demo/SKILL.md':'---\ndescription: Demonstration\n---\nSample body',
  }));
  await page.waitForURL(webOrigin+'/#'+path);
  await page.locator('#plugin-enabled').waitFor();
  await nav.waitFor({state:'detached'});
  expect((await call('/plugins/navigation')).pinnedPlugins).toEqual([id]);
  for(const suffix of ['','/home','/settings']){
    if(suffix)await page.goto(webOrigin+'/#'+path+suffix);
    await page.waitForURL(webOrigin+'/#'+path);
    await page.locator('#plugin-enabled').waitFor();
    expect(await page.locator('#plugin-pin,iframe').count()).toBe(0);
    expect(await page.getByText('固定到导航栏',{exact:true}).count()).toBe(0);
    expect(await page.getByText('打开主页',{exact:true}).count()).toBe(0);
    expect(await page.getByRole('button',{name:'插件设置',exact:true}).count()).toBe(0);
  }
  await installZip(call,await pack({...manifest,pages:{settings},version:'1.2.0',pinned:false},'',files));
  const settingsTab=page.getByRole('button',{name:'插件设置',exact:true});
  await settingsTab.waitFor();
  expect(await nav.count()).toBe(0);
  expect(await page.locator('#plugin-pin').count()).toBe(0);
  expect(await page.getByText('打开主页',{exact:true}).count()).toBe(0);
  await page.goto(webOrigin+'/#'+path+'/home');
  await page.waitForURL(webOrigin+'/#'+path);
  await settingsTab.click();
  await frame.getByText('settings body').waitFor();
  await page.waitForURL(webOrigin+'/#'+path+'/settings');
  await page.getByRole('button',{name:'插件管理',exact:true}).click();
  await installZip(call,await pack({...manifest,pages:{home},version:'1.3.0',pinned:false},'',files));
  await nav.waitFor();
  expect(await nav.getAttribute('href')).toBe('#'+path+'/home');
  expect(await page.locator('#plugin-pin').isChecked()).toBe(true);
  await nav.click();
  await frame.getByLabel('draft').waitFor();
  expect(errors).toEqual([]);
},30000);

it('reconciles the settings route on SSE reconnect without remounting or losing input',async()=>{
  const {page,frame,webOrigin,requests,call}=await browser([]);
  await installZip(call,await pack(manifest,'',{...files,[settings]:input}));
  await page.route('**/plugins/updates',route=>route.fulfill({contentType:'text/event-stream',
    body:'event: updates\ndata: {"count":0,"reason":"snapshot"}\n\n'}),{times:1});
  await page.goto(webOrigin+'/#'+path+'/settings');
  const field=frame.getByLabel('draft');
  await field.fill('keep draft');
  const src=await page.locator('iframe').getAttribute('src');
  await expect.poll(()=>requests.filter(r=>r.path==='/plugins/updates').length,{timeout:9000}).toBe(2);
  await expect.poll(()=>requests.filter(r=>r.path==='/plugins').length).toBe(2);
  const item=(await call('/plugins')).items[0];
  await call(path+'/pinned','PATCH',{installationRevision:item.installationRevision,pinned:false});
  await page.locator('#sr-sidebar [data-plugin="'+id+'"]').waitFor({state:'detached'});
  expect(await page.locator('iframe').getAttribute('src')).toBe(src);
  expect(await field.inputValue()).toBe('keep draft');
  expect(requests.filter(r=>r.path===path+'/pages/settings')).toHaveLength(1);
},22000);

it('offers recovery when page metadata cannot be read before mounting a Frame',async()=>{
  const {page,frame,call,webOrigin}=await browser([]);
  await installZip(call,await pack(manifest,'',files));
  for(const [role,resource] of [['home',path+'/pages'],['settings','/plugins']] as const){
    await page.route('**'+resource,route=>route.fulfill({status:503,json:{success:false,errorCode:'METADATA_FAILED'}}),{times:1});
    await page.goto(webOrigin+'/#'+path+'/'+role);
    await page.getByText('查看错误详情').click();
    await page.getByText('METADATA_FAILED',{exact:false}).waitFor();
    expect(await page.locator('iframe').count()).toBe(0);
    await page.getByText('重新加载',{exact:true}).click();
    if(role==='home')await frame.getByLabel('draft').waitFor();
    else await frame.getByText('settings body').waitFor();
  }
},25000);

it('aborts pending plugin data reads on exit and when the active instance is retired',async()=>{
  const {page,webOrigin,call}=await browser([]);
  const pending=`import {useSRPlugin} from '@sillyrealms/sdk';
    import {useEffect} from 'react';
    export default function Page(){
      const {pluginData}=useSRPlugin();
      useEffect(()=>{void pluginData.get({scope:'settings',scopeId:'',key:'draft'}).catch(()=>{});},[pluginData]);
      return <p>loading</p>;
    }`;
  await installZip(call,await pack(manifest,'',{...files,[home]:pending,[settings]:pending}));
  await page.addInitScript(`{
    const request=window.fetch;
    window.reads=[];
    window.fetch=(url,init)=>{
      if(!String(url).includes('/plugins/demo/pages/data/get'))return request(url,init);
      window.reads.push(init.signal);
      return new Promise((_,reject)=>init.signal.addEventListener('abort',()=>reject(init.signal.reason),{once:true}));
    };
  }`);
  await page.goto(webOrigin+'/#'+path+'/home');
  const signals=()=>page.evaluate('window.reads.map(signal=>signal.aborted)');
  await expect.poll(signals).toEqual([false]);
  await page.getByRole('button',{name:'插件管理',exact:true}).click();
  await expect.poll(signals).toEqual([true]);
  await page.getByRole('button',{name:'插件设置',exact:true}).click();
  await expect.poll(signals).toEqual([true,false]);
  await call(path+'/enabled','PATCH',{enabled:false});
  await page.waitForURL(webOrigin+'/#'+path);
  await expect.poll(signals).toEqual([true,true]);
  expect(await page.locator('iframe').count()).toBe(0);
},20000);
