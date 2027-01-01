import {it,expect} from 'vitest';
import {browser,bundle} from '../fixtures/browser.js';
import {installZip,pack,manifest,script} from '../fixtures/plugins/index.js';
import {choice,runCard} from '../fixtures/world.js';
import {textConfig} from '../fixtures/model-credentials.js';

it('binds the SDK to a complete frozen card, edits an explicit run and refreshes on deletion',async()=>{
  const {frame,call,enter,errors}=await browser(['ok']);
  await call('/api-model-configs','POST',textConfig);
  const card=runCard();
  Object.assign(card.data,{lorebook:[{id:'raw',enabled:false,prompt:'unrendered'}]});
  await call('/worlds/import','POST',card);
  const {sessionId}=await call('/world-sessions','POST',choice);
  const session='/sessions/'+sessionId,runs=session+'/threads/main/runs';
  const openingId=(await call(runs)).items[0].id;
  const {runId}=await call(runs,'POST',{agentId:'narrative',input:'hello'});
  const component=`
    import {useState} from 'react'
    import {useSRState,useSRStateAPI,useSRWorld} from '@sillyrealms/sdk'
    export default function Panel(){
      const world=useSRWorld()
      const state=useSRStateAPI()
      const [snapshots,show]=useState('')
      const latest=useSRState('money',{scope:'run'})
      const fixed=useSRState('money',{scope:'run',runId:${JSON.stringify(runId)}})
      if(!Object.isFrozen(world.state.run)||latest.set||world.worldId!=='demo')throw Error('Bad binding')
      async function read(){
        const current=await state.latestRunSnapshot()
        const previous=await state.previousRunSnapshot({threadId:'main',runId:${JSON.stringify(runId)}})
        show([current,previous].map(s=>s?s.runId+'='+s.values.money:'empty').join('/'))
      }
      return <><button onClick={()=>fixed.set(400)}>
        {[world.lorebook[0].prompt,world.state.run[1].value,
          latest.loading?'loading':latest.exists?latest.value:'empty',
          fixed.loading?'loading':fixed.error?'gone':fixed.exists?fixed.value:'empty'].join('/')}
      </button><button onClick={read}>Snapshots</button><output>{snapshots}</output></>
    }`;
  await installZip(call,await pack(manifest,script,{'components/Widget.tsx':component}));
  await enter(sessionId);
  await frame.getByText('unrendered/500/empty/empty').waitFor();
  const read=frame.getByRole('button',{name:'Snapshots'});
  await read.click();
  await frame.getByText('empty/empty',{exact:true}).waitFor();
  await call(session+'/world/state/update','POST',{target:{scope:'run',runId:openingId},
    updates:card.data.state.run.map(({id,value})=>({path:id,value}))});
  await frame.getByText('unrendered/500/500/500').click();
  await frame.getByText('unrendered/500/400/400').waitFor();
  await read.click();
  await frame.getByText(runId+'=400/'+openingId+'=500',{exact:true}).waitFor();
  expect(await call(session+'/world/state/query','POST',{target:{scope:'run'},paths:['money']})).toEqual([{path:'money',value:400}]);
  await call(runs+'/tail?runId='+runId,'DELETE');
  await frame.getByText('unrendered/500/500/gone').waitFor();
  expect(errors).toEqual([]);
},30000);

it.skipIf(!process.env.SR_TEST_WORLDS)('refreshes the packaged inn ledger and loads character portraits through the SDK',async()=>{
  const {frame,page,call,enter,errors}=await browser(['ok']);
  await page.setViewportSize({width:1360,height:860});
  await call('/api-model-configs','POST',textConfig);
  await call('/worlds/import','POST',await bundle('inn'));
  const {sessionId}=await call('/world-sessions','POST',{expectedRevision:1,worldId:'sr-world-xiaofanguan',
    userCharacterId:'keeper',openingId:'morning-service'});
  const session='/sessions/'+sessionId,runs=session+'/threads/main/runs';
  const fields:{id:string;value:unknown}[]=(await call('/worlds/sr-world-xiaofanguan')).state.run;
  const openingId=(await call(runs)).items[0].id;
  await call(session+'/world/state/update','POST',{target:{scope:'run',runId:openingId},
    updates:fields.map(({id,value})=>({path:id,value}))});
  const {runId}=await call(runs,'POST',{agentId:'narrative',input:'记账'});
  await enter(sessionId);
  const ledger=frame.getByRole('region',{name:'饭馆账本'});
  const cash=ledger.locator('.inn-balance b').first();
  await expect.poll(()=>cash.textContent()).toBe('500');
  await call(session+'/world/state/update','POST',{target:{scope:'run',runId},updates:[{path:'money',value:415}]});
  await expect.poll(()=>cash.textContent()).toBe('415');
  await call(runs+'/tail?runId='+runId,'DELETE');
  await expect.poll(()=>cash.textContent()).toBe('500');
  await ledger.getByRole('button',{name:'角色'}).click();
  await ledger.getByRole('button',{name:'李鱼儿'}).click();
  await ledger.getByRole('button',{name:'算账'}).click();
  const portrait=ledger.getByRole('img',{name:'李鱼儿 · 算账'});
  await expect.poll(()=>portrait.evaluate(img=>Reflect.get(img,'naturalWidth'))).toBeGreaterThan(0);
  expect(errors).toEqual([]);
},30000);
