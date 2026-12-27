import {test} from 'node:test';
import assert from 'node:assert/strict';
import {cpSync,mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {chromium} from 'playwright';
import {buildBranding,webBrand} from './build-branding.mjs';

function workspace(t) {
  const dir=mkdtempSync(join(tmpdir(),'sr-brand-'));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  return dir;
}

test('both packages share one page, identity and template changes propagate independently',t=>{
  const dir=workspace(t),src=join(dir,'branding');
  cpSync('branding',src,{recursive:true});
  const build=()=>buildBranding('desktop',dir,src);
  const original=build();
  assert.equal(original,buildBranding('android',dir,src));
  const icon=()=>readFileSync(join(dir,'splash/icon.png'));
  const initial=icon();
  assert.equal(initial.readUInt32BE(16),1024);
  const logo=join(src,'identity/logo.svg');
  cpSync(logo,join(src,'identity/app-icon.svg'));
  writeFileSync(logo,'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 32" fill="currentColor"><path d="M2 2L32 30L62 2Z"/></svg>');
  const mark=build();
  assert.notEqual(mark,original);
  assert.notDeepEqual(icon(),initial);
  writeFileSync(join(src,'brand.json'),JSON.stringify({...webBrand(src).brand,icon:'app-icon.svg'}));
  const baseline=build();
  assert.equal(baseline,mark);
  assert.deepEqual(icon(),initial);
  const word=join(src,'identity/wordmark.svg');
  writeFileSync(word,readFileSync(word,'utf8').replace('skewX(-9)','skewX(-8)'));
  const updated=build();
  assert.notEqual(updated,baseline);
  const template=join(src,'splash/alternate');
  cpSync(join(src,'splash/split-star'),template,{recursive:true});
  writeFileSync(join(template,'style.css'),'body { color: red }');
  writeFileSync(join(src,'splash/manifest.json'),'{"template":"alternate","protocol":1}');
  assert.notEqual(build(),updated);
  cpSync('branding/splash/manifest.json',join(src,'splash/manifest.json'));
  assert.equal(build(),updated);
  writeFileSync(logo,'<svg><script>alert(1)</script></svg>');
  assert.throws(build,/Unsupported SVG/);
});

test('offline launch and recovery follow the latest host snapshot and expose only retry',async t=>{
  const dir=workspace(t);
  buildBranding('desktop',dir);
  const browser=await chromium.launch({...process.platform==='darwin'&&{channel:'chrome'}});
  t.after(()=>browser.close());
  const url=pathToFileURL(join(dir,'splash/index.html')).href;
  const page=await browser.newPage();
  const errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  page.on('request',request=>assert.equal(request.url(),url));
  await page.addInitScript(()=>{
    window.events=[];
    window.SRLaunchPort={postMessage:value=>window.events.push(value)};
  });
  for (const [mode,width,height] of [['launch',1240,860],['restore',390,844],['restore',740,315]]) {
    await page.setViewportSize({width,height});
    await page.goto(url);
    assert.deepEqual(errors,[]);
    assert.deepEqual(await page.evaluate(()=>window.events),['mounted']);
    const state={id:5,protocol:1,seq:2,phase:'themes',type:'state',mode,language:'zh-CN',reducedMotion:width!==1240};
    const send=fields=>page.evaluate(snapshot=>window.SRLaunchPort.onmessage({data:JSON.stringify(snapshot)}),{...state,...fields});
    await send({});
    assert.equal(await page.locator('h1').isVisible(),mode==='launch');
    assert.match(await page.locator('#label').innerText(),mode==='launch'?/主题/:/恢复阅读/);
    await send({seq:1,phase:'updates'});
    await send({id:6,seq:10,phase:'ready'});
    await send({seq:3,phase:'opening'});
    assert.equal(await page.locator('#fill').evaluate(el=>el.style.width),'34%');
    await send({seq:4,phase:'ready'});
    await page.waitForFunction(()=>document.getElementById('fill').style.width==='91%',null,{timeout:1500});
    assert.equal(await page.locator('#still').isVisible(),false);
    if (process.env.SR_SPLASH_SHOTS) {
      await page.waitForTimeout(1100);
      await page.screenshot({path:join(process.env.SR_SPLASH_SHOTS,mode+width+'.png')});
    }
    await send({seq:5,phase:'ready',error:'page'});
    await page.getByRole('button',{name:'重新加载'}).click({timeout:2000});
    assert.deepEqual(await page.evaluate(()=>window.events),['mounted','retry']);
    await send({type:'dismiss',seq:6});
  }
  assert.deepEqual(errors,[]);
});
