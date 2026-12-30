import {it,expect} from 'vitest';
import {browser} from '../fixtures/browser.js';
import {choice} from '../fixtures/world.js';
import {installZip,pack,manifest,script} from '../fixtures/plugins/index.js';

const widget=`
import {memo,useRef,useState} from 'react'
import {useSRSession,useSRWorld,useSRRunAPI,useSRSessionEvents} from '@sillyrealms/sdk'
function frozen(obj){
  return !obj || typeof obj!=='object' || Object.isFrozen(obj)&&Object.values(obj).every(frozen)
}
const World=memo(function World(){
  const world=useSRWorld(),renders=useRef(0)
  return <span data-world="">{world.id}:{++renders.current}</span>
})
const Services=memo(function Services(){
  const runs=useSRRunAPI(),events=useSRSessionEvents(),renders=useRef(0)
  return <span data-services="">{Object.keys(runs).length}:{++renders.current}</span>
})
function Session(){
  const session=useSRSession(),runs=useSRRunAPI(),first=useRef(runs)
  const [label,set]=useState('save scene')
  if(!frozen(session)||runs!==first.current||Object.keys(session).sort().join()!=='runtimeConfig,sessionId,thread,title')throw Error('bad snapshot')
  return <button data-status={session.thread.status} onClick={async()=>{
    const runId=session.thread.latestRunId
    await runs.setData({key:'scene',runId,value:'sea'})
    set('saved scene')
  }}>{label}</button>
}
export default function Widget(){return <><World/><Services/><Session/></>}
`;
const setting=(sid:string,other:string)=>`
import {useRef,useState} from 'react'
import {useSRRunAPI,useSRPlugin} from '@sillyrealms/sdk'
export default function Settings(){
  const [second,switchTarget]=useState(false)
  const runs=useSRRunAPI({sessionId:second?${JSON.stringify(other)}:${JSON.stringify(sid)}}),first=useRef(runs)
  const {pluginData}=useSRPlugin()
  if((runs===first.current)===second||Object.keys(runs).sort().join()!=='getData,queryData')throw Error('bad settings reader')
  const [label,set]=useState('read scene')
  if(second)return <button onClick={async()=>{
    const [past,next]=await Promise.all([first.current.queryData({key:'scene'}),runs.queryData({key:'scene'})])
    set(past.items[0].value+' '+next.items.length)
  }}>compare {label}</button>
  return <><button onClick={()=>switchTarget(true)}>switch save</button><button onClick={async()=>{
    const addr={scope:'test',scopeId:'',key:'scene'}
    await pluginData.set({...addr,value:42})
    const config=await pluginData.get(addr)
    await pluginData.list({scope:'test',scopeId:''})
    await pluginData.delete(addr)
    const page=await runs.queryData({key:'scene'})
    const row=await runs.getData({runId:page.items[0].runId,key:'scene'})
    set(row.value+' '+config.value)
  }}>{label}</button></>
}`;

it('isolates Frame subscriptions, freezes snapshots and rebinds Settings after an instance replacement',async()=>{
  const {frame,setup,page,webOrigin,enter,model,call,errors}=await browser(['hold']);
  const {sessionId}=await setup();
  const other=await call('/world-sessions','POST',choice);
  await installZip(call,await pack(manifest,script,{'components/Widget.tsx':widget,'components/Setting.tsx':setting(sessionId,other.sessionId)}));
  await enter(sessionId);
  await frame.getByText('save scene').click();
  await frame.getByText('saved scene').waitFor();
  const counters=()=>Promise.all(['world','services'].map(k=>frame.locator('[data-'+k+']').innerText()));
  const before=await counters();
  expect(before).toEqual(['demo:1','8:1']);
  const draft=frame.getByLabel('输入消息');
  try{
    await draft.fill('go');await draft.press('Control+Enter');
    await frame.locator('[data-status="generating"]').waitFor();
    await expect.poll(()=>model.requests.length).toBe(1);
    expect(await counters()).toEqual(before);
  }finally{model.release();}
  await frame.locator('[data-status="idle"]').waitFor();
  expect(await counters()).toEqual(before);
  await page.goto(webOrigin+'/#/plugins/demo/test');
  await page.getByRole('button',{name:'插件设置',exact:true}).click();
  const read=frame.getByText('read scene');
  const bindings=new Set<string|undefined>();
  page.on('request',r=>{
    if(/\/plugins\/demo\/test\/(run-)?data\//.test(r.url()))bindings.add(r.headers()['x-sr-binding']);
  });
  await read.click();await frame.getByText('sea 42').waitFor();
  await frame.getByText('switch save').click();
  await frame.getByText('compare sea 42').click();
  await frame.getByText('compare sea 0').waitFor();
  expect(bindings.size).toBe(1);
  expect(bindings.has(undefined)).toBe(false);
  await call('/plugins/demo/test/retry','POST');
  await read.click();await frame.getByText('sea 42').waitFor();
  expect(bindings.size).toBe(2);
  expect(errors).toEqual([]);
},35000);

it('stops the accepted side run without changing the main turn or composer',async()=>{
  const {frame,setup,enter,model,call,errors}=await browser(['hold']);
  const {sessionId,runs}=await setup();
  const original=(await call(runs)).items[0].id;
  await installZip(call,await pack(manifest,script,{'components/Widget.tsx':`
    import {useState} from 'react'
    import {useSRRunAPI,useSRThreadAPI,useSRAgentAPI,useSRSession} from '@sillyrealms/sdk'
    export default function Stop(){
      const runs=useSRRunAPI(),threads=useSRThreadAPI(),agent=useSRAgentAPI()
      const {runtimeConfig,thread}=useSRSession(),[runId,accept]=useState(''),[done,set]=useState(false)
      const threadId='other'
      async function start(){
        await threads.create({id:threadId})
        const result=await agent.run({threadId,agentId:runtimeConfig.agentId,input:'only side'},{onAccepted:accept})
        set((await runs.get({runId:result.runId,threadId})).status==='stopped')
      }
      return <button onClick={runId?()=>runs.stop({threadId,runId}):start}>
        {done?'stopped '+thread.status:runId?'stop side':'start side'}
      </button>
    }
  `}));
  await enter(sessionId);
  const draft=frame.getByLabel('输入消息');
  await draft.fill('untouched');
  try{
    await frame.getByText('start side').click();
    await expect.poll(()=>model.requests.length).toBe(1);
    await frame.getByText('stop side').click();
    await frame.getByText('stopped idle').waitFor();
    expect(await draft.textContent()).toBe('untouched');
    expect((await call(runs)).items[0].id).toBe(original);
    expect(errors).toEqual([]);
  }finally{model.release();}
},30000);

it('rechecks the catalog when Settings loads a new instance ahead of its notification',async()=>{
  const {frame,page,webOrigin,call,errors,requests}=await browser();
  await installZip(call,await pack(manifest,script,{
    'components/Setting.tsx':"export default function Settings(){return <span>new settings</span>}",
  }));
  // Simulate a delayed catalog stream while keeping the first page selection.
  await page.route('**/plugins/updates',route=>route.fulfill({status:200,contentType:'text/event-stream',body:'event: updates\ndata: {"count":0}\n\n'}));
  await page.goto(webOrigin+'/#/plugins/demo/test');
  const tab=page.getByRole('button',{name:'插件设置',exact:true});
  await tab.waitFor();
  await call('/plugins/demo/test/retry','POST');
  await tab.click();
  await frame.getByText('new settings').waitFor();
  expect(requests.filter(r=>r.path==='/plugins/demo/test/pages/settings')).toHaveLength(2);
  expect(errors).toEqual([]);
},30000);
