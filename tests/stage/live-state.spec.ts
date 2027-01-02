import {installZip} from '../fixtures/plugins/index.js';
import {it,expect} from 'vitest';
import type {Route} from 'playwright';
import {buffer} from 'node:stream/consumers';
import {ZipFile} from '@sillyrealms/server/testing';
import {browser} from '../fixtures/browser.js';
import {card,choice} from '../fixtures/world.js';
import {textConfig} from '../fixtures/model-credentials.js';
import {author} from '../fixtures/extensions/index.js';

const edit=(label:string,hp:number)=>`
import {useState} from 'react'
import {useSRStateAPI,useSRSession,useSRWorld} from '@sillyrealms/sdk'
export default function Edit(){
 const api=useSRStateAPI(),{runtimeConfig:c}=useSRSession()
 const [label,set]=useState('${label}')
 async function apply(){
   const local={scope:'session'}
   await api.update(local,[{path:'hp',value:${hp}}])
   set('${label} '+(await api.query(local,['hp']))[0].value)
 }
 if(c.ui.slots.length!==0||useSRWorld().id!=='demo'||['provider','observationEnabled','storyAfterExpanded','storyRunAsideExpanded','worldId','openingId','userCharacterId','characters','apiKey'].some(k=>k in c))throw Error('unexpected binding')
 return <button onClick={apply}>{label}</button>
}`;
it('lets both same-named components finish state updates while hidden during generation, with no inference dependencies',async()=>{
  const {frame,page,enter,model,requests,call,errors}=await browser(['hold']);
  const zip=new ZipFile(),body=buffer(zip.outputStream);
  const world=card();
  const slots=[{id:'edit',slot:'story.after',name:'Edit',component:'Edit'}];
  const path='components/Edit.tsx';
  Object.assign(world.data,{ui:{components:[{id:'Edit',path:'sr-asset://'+path}],slots}});
  zip.addBuffer(Buffer.from(JSON.stringify(world)),'world.json');
  zip.addBuffer(Buffer.from(edit('world',6)),path);zip.end();
  await call('/worlds/import','POST',await body);
  await call('/api-model-configs','POST',textConfig);

  const {sessionId}=await call('/world-sessions','POST',choice);
  const session='/sessions/'+sessionId;
  await installZip(call,await author('test/widget',undefined,'',{[path]:edit('widget',7)},undefined,{components:[{id:'Edit',path}],slots}));
  await page.setViewportSize({width:390,height:844});
  await enter(sessionId);
  const view=await call(session);
  expect(view.world).toMatchObject({id:choice.worldId,revision:choice.expectedRevision,userCharacterId:choice.userCharacterId,openingId:choice.openingId});
  for(const key of ['worldId','userCharacterId','openingId','provider','characters','apiKey']){
    expect(view).not.toHaveProperty(key);
    expect(view.runtimeConfig).not.toHaveProperty(key);
  }
  // Start both updates while the tabs are visible, then let them finish during the turn.
  const pending:Route[]=[];
  await page.route('**'+session+'/world/state/update',route=>{pending.push(route);});
  const edits=[['world',6],['widget',7]] as const;
  const tab=(label:string)=>frame.getByRole('tab',{name:'Edit · '+(label==='world'?world.data.name:'widget'),exact:true});
  for(const [index,[label]] of edits.entries()){
    await tab(label).click();
    await frame.getByRole('button',{name:label,exact:true}).click();
    await expect.poll(()=>pending.length).toBe(index+1);
  }
  const draft=frame.getByLabel('输入消息');
  await draft.fill('hello');await draft.press('Control+Enter');
  const saved=async()=>(await call('/world-sessions')).items[0].sessions[0].updatedAt;
  try{
    await expect.poll(()=>model.requests.length).toBe(1);
    const before=await saved();
    await frame.getByRole('tablist',{name:'叙事附属区'}).waitFor({state:'hidden'});
    for(const [index,[label,hp]] of edits.entries()){
      await pending[index]!.continue();
      await frame.getByText(label+' '+hp,{exact:true}).waitFor({state:'attached'});
      expect(await saved()).toEqual(before);
      expect((await call(session+'/threads/main/runs')).items[0].status).toBe('running');
    }
    expect(requests.filter(r=>r.path===session+'/world/state/update')).toHaveLength(2);
    expect(requests.filter(r=>r.path.endsWith('/ui/components')).map(r=>JSON.parse(r.body!).components[0].id).sort())
      .toEqual(['Edit','Edit']);
    expect(requests.filter(r=>r.path.startsWith('/world-sessions'))).toHaveLength(0);
  }finally{model.release();}
  await expect.poll(async()=>(await call(session+'/threads/main/runs')).activeRunId).toBeNull();
  for(const [label,hp] of edits){
    await tab(label).click();
    await frame.getByRole('button',{name:label+' '+hp,exact:true}).waitFor();
  }
  expect(model.requests).toHaveLength(1);
  expect(errors).toEqual([]);
},30000);
