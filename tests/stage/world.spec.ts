import {narrative} from '../fixtures/world-capabilities/narrative.js';
import {it,expect} from 'vitest';
import {browser,bundle} from '../fixtures/browser.js';
import {textConfig} from '../fixtures/model-credentials.js';
import {installZip,pack,manifest,script} from '../fixtures/plugins/index.js';
import {choice,runCard} from '../fixtures/world.js';

it('loads both driving lessons with their bundled scene and restores saved selection',async()=>{
  const {page,frame,enter,call,requests,errors}=await browser([]);
  await call('/api-model-configs','POST',textConfig);
  const {id:worldId,revision:expectedRevision}=await call('/worlds/import','POST',await bundle('driving'));
  for(const openingId of ['harbor','s-course']){
    const {sessionId}=await call('/world-sessions','POST',{worldId,expectedRevision,openingId,userCharacterId:'brother'});
    await enter(sessionId);
    await frame.locator('.drive-scene canvas').waitFor();
    await frame.locator('.drive-tag').filter({hasText:openingId==='harbor'?'泊入':'S'}).waitFor();
    await page.reload();
    await frame.locator('.drive-scene canvas').waitFor();
    expect(requests.some(r=>r.path==='/sessions/'+sessionId+'/world/state/query')).toBe(true);
  }
  expect(errors).toEqual([]);
},60000);

it('unmounts the driving overlay without stopping the accepted turn, draft or platform dictation',async()=>{
  const {page,frame,enter,call,requests,model,errors}=await browser(['hold']);
  // Keep the actual WebGL scene and layout, but reduce GPU work under SwiftShader.
  await page.addInitScript(()=>Object.defineProperty(globalThis,'devicePixelRatio',{value:0.4}));
  const timing={timeout:30000};
  page.setDefaultTimeout(timing.timeout);
  await page.addInitScript(`window.SpeechRecognition=class{
    start(){window.finish=()=>this.onresult?.({results:[[{transcript:'慢一点'}]]})}
    abort(){window.finish=null}
  }`);
  const path='/agent-definitions/items/narrative',standard=await call(path);
  await call(path,'PUT',{definition:narrative,expectedRevision:standard.revision});
  await call('/api-model-configs','POST',textConfig);
  const {id:worldId,revision:expectedRevision}=await call('/worlds/import','POST',await bundle('driving'));
  const {sessionId}=await call('/world-sessions','POST',{worldId,expectedRevision,openingId:'harbor',userCharacterId:'brother'});
  await enter(sessionId);
  const session='/sessions/'+sessionId,draft=frame.getByLabel('输入消息');
  const toggle=page.getByRole('switch',{name:'练车界面'});
  const scene=frame.locator('.drive-scene canvas');
  await scene.waitFor();
  const picker=frame.getByRole('dialog',{name:'这次练车的小禾'});
  // Software-rendered WebGL can stall pointer hit testing on CI runners.
  const start=picker.getByRole('button',{name:'开始练车'});
  await start.waitFor();
  await start.press('Enter');
  await picker.waitFor({state:'hidden'});
  await draft.fill('提醒小禾');
  await expect.poll(()=>draft.textContent(),timing).toContain('提醒小禾');
  await draft.press('Control+Enter');
  try{
    await expect.poll(()=>model.requests.length,timing).toBe(1);
    const before=await call(session+'/threads/main/runs');
    expect(before.activeRunId).toBeTruthy();
    expect(await frame.getByText('世界状态已更新',{exact:true}).count()).toBe(0);
    await draft.fill('下一句');
    await draft.evaluate(el=>el.setAttribute('data-original','true'));
    await page.getByRole('button',{name:'会话面板',exact:true}).press('Enter');
    await toggle.waitFor();
    expect(await page.getByRole('switch',{name:'状态更新提示'}).count()).toBe(0);
    await toggle.press('Enter');
    await scene.waitFor({state:'detached'});
    expect((await call(session+'/threads/main/runs')).activeRunId).toEqual(before.activeRunId);
    expect(await draft.getAttribute('data-original')).toBe('true');
    expect(await draft.textContent()).toContain('下一句');
  }finally{model.release();}
  await expect.poll(async()=>(await call(session+'/threads/main/runs')).activeRunId,timing).toBeNull();
  const queries=()=>requests.filter(r=>r.path===session+'/world/state/query').length;
  const previous=queries();
  await toggle.press('Enter');
  await scene.waitFor();
  await expect.poll(queries,timing).toBeGreaterThan(previous);
  const panel=page.getByRole('button',{name:'会话面板',exact:true});
  await panel.press('Enter');
  await frame.getByLabel('开始语音输入').press('Enter');
  await page.waitForFunction('typeof window.finish==="function"');
  await panel.press('Enter');
  await toggle.press('Enter');
  await scene.waitFor({state:'detached'});
  await page.evaluate('window.finish()');
  await expect.poll(()=>draft.textContent(),timing).toContain('慢一点');
  expect(model.requests).toHaveLength(1);
  expect(requests.filter(r=>r.path.endsWith('/stop'))).toHaveLength(0);
  expect(errors).toEqual([]);
},150000);


it('keeps the SDK and both stored state scopes available when inference uses no world and loads sparse preferences only on edits',async()=>{
  const {frame,page,call,enter,model,requests,errors}=await browser(['ok']);
  const path='/agent-definitions/items/narrative';
  await call(path,'PUT',{definition:{...narrative,useWorld:false,instructions:[]},expectedRevision:(await call(path)).revision});
  await call('/api-model-configs','POST',textConfig);
  await call('/worlds/import','POST',runCard());
  const body=`
    import {useSRState,useSRWorld} from '@sillyrealms/sdk'
    export default function Scene(){
      const world=useSRWorld(),hp=useSRState('hp',{scope:'session'}),night=useSRState('night',{scope:'global'})
      return <div><output data-world={JSON.stringify([world.id,world.userCharacterId,world.openingId,hp.value,night.value])}/>
        <button onClick={()=>hp.set(7)}>reduce hp</button><button onClick={()=>night.set(true)}>night</button></div>
    }`;
  await installZip(call,await pack(manifest,script,{'components/Widget.tsx':body}));
  const {sessionId}=await call('/world-sessions','POST',choice);
  const session='/sessions/'+sessionId;
  const first=await call(session);
  expect(first.runtimeConfig.ui).toEqual({slots:[],messageRules:[],messageRuleOrder:[]});
  expect(first).not.toHaveProperty('main');
  expect(first).not.toHaveProperty('ui');
  await enter(sessionId);
  const value=async()=>JSON.parse((await frame.locator('[data-world]').getAttribute('data-world'))!);
  await expect.poll(value).toEqual(['demo','me','first',9,false]);
  expect(await call(session)).toEqual(first);
  expect(requests.filter(r=>r.path===session&&r.method==='PATCH')).toEqual([]);
  await frame.getByRole('button',{name:'reduce hp'}).click();
  await expect.poll(value).toEqual(['demo','me','first',7,false]);
  await frame.getByRole('button',{name:'night',exact:true}).click();
  await expect.poll(value).toEqual(['demo','me','first',7,true]);
  await page.reload();
  await expect.poll(value).toEqual(['demo','me','first',7,true]);
  const draft=frame.getByLabel('输入消息');
  await draft.fill('hello');await draft.press('Control+Enter');
  await frame.getByText('Okay',{exact:false}).first().waitFor();
  expect(model.requests).toHaveLength(1);
  expect(JSON.stringify(model.requests[0]!.payload.messages)).not.toContain('可支配');
  const next=await call('/world-sessions','POST',choice);
  await enter(next.sessionId);
  await expect.poll(value).toEqual(['demo','me','first',9,true]);
  expect(errors).toEqual([]);
},45000);
