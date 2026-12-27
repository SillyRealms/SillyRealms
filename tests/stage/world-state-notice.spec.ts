import {it,expect} from 'vitest';
import {browser} from '../fixtures/browser.js';
import {installZip,manifest,pack,script} from '../fixtures/plugins/index.js';
import {choice,runCard} from '../fixtures/world.js';
import {textConfig} from '../fixtures/model-credentials.js';

it('delivers committed state changes to the SDK without adding a world notification',async()=>{
  const {frame,enter,call,requests,errors}=await browser([]);
  await call('/api-model-configs','POST',textConfig);
  await call('/worlds/import','POST',runCard());
  const {sessionId}=await call('/world-sessions','POST',choice);
  await installZip(call,await pack(manifest,script,{'components/Widget.tsx':`
    import {useLayoutEffect,useState} from 'react';
    import {useSRSession} from '@sillyrealms/sdk';
    export default function Observer(){
      const {events}=useSRSession();
      const [scopes,setScopes]=useState([]);
      useLayoutEffect(()=>events.subscribe({events:['state.changed']},({provider,data})=>{
        const scope=provider==='platform'?data.scope:data.payload.scope;
        setScopes(previous=>[...previous,scope]);
      }),[events]);
      return <span data-scopes={scopes.join(',')}/>;
    }`}));
  const state='/sessions/'+sessionId+'/world/state/';
  const update=(target:object,path:string,value:unknown)=>call(state+'update','POST',{target,updates:[{path,value}]});
  const [{runId,version}]=await call(state+'query','POST',{target:{scope:'run'},paths:['money']});
  await enter(sessionId);
  const observer=frame.locator('[data-scopes]');
  await observer.waitFor({state:'attached'});
  const draft=frame.getByLabel('输入消息');
  await draft.fill('正在输入');
  await update({scope:'session'},'hp',9);
  await update({scope:'session'},'hp',-1);
  await update({scope:'run',runId,expectedVersion:version},'money',450);
  await update({scope:'global'},'night',true);
  await update({scope:'session'},'hp',8);
  await expect.poll(()=>observer.getAttribute('data-scopes')).toBe('run,global,session');
  expect(await frame.locator('.stage-floating [role="status"]').count()).toBe(0);
  expect(await frame.getByText('世界状态已更新',{exact:true}).count()).toBe(0);
  expect(await draft.evaluate(el=>el===el.ownerDocument.activeElement)).toBe(true);
  expect(await draft.textContent()).toContain('正在输入');
  expect(requests.filter(r=>r.path.startsWith(state))).toEqual([]);
  expect(errors).toEqual([]);
},30000);
