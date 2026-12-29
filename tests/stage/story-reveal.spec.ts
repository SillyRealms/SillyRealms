import {expect,it} from 'vitest';
import {browser} from '../fixtures/browser.js';
import {author} from '../fixtures/extensions/index.js';
import {installZip} from '../fixtures/plugins/index.js';

it('reveals only enabled panels of the calling provider without saving a preference',async()=>{
  const {frame,page,call,setup,enter,requests,errors}=await browser();
  const {sessionId,session}=await setup();
  const other='export default ()=><span>其他内容</span>';
  await installZip(call,await author('demo/other',undefined,'',{'components/Other.tsx':other},undefined,{
    components:[{id:'Other',path:'components/Other.tsx'}],
    slots:[{id:'foreign',name:'其他',slot:'story.after',component:'Other'}]
  }));
  await installZip(call,await author('demo/reveal',undefined,'',{
    'components/Command.tsx':`import {useSRCommand,useSRUI} from '@sillyrealms/sdk'
      import {useState} from 'react'
      export default function Command(){
        const ui=useSRUI(),[result,set]=useState('')
        useSRCommand({id:'display',title:'展示',execute({rawArgs}){set(rawArgs+' '+ui.reveal(rawArgs))}})
        return result?<output>{result}</output>:null
      }`,
    'components/First.tsx':other,
    'components/Scene.tsx':'export default ({active})=><b>{active?"查看场景":"等待"}</b>',
    'components/Note.tsx':'export default ({active})=><b>{active?"查看笔记":"等待"}</b>'
  },undefined,{
    components:['Command','First','Scene','Note'].map(id=>({id,path:'components/'+id+'.tsx'})),
    slots:[{id:'command',name:'展示',slot:'composer.button',component:'Command'},
      {id:'first',name:'首项',slot:'story.run.aside',component:'First'},
      {id:'scene',name:'场景',slot:'story.run.aside',component:'Scene'},
      {id:'note',name:'笔记',slot:'story.after',component:'Note'}]
  }));
  const aside=frame.locator('[data-story-aside-toggle]'),after=frame.locator('[data-story-after-toggle]');
  const draft=frame.getByLabel('输入消息');
  async function run(id:string,status:string){
    // The composer becomes usable before the extension module registers /display.
    await expect.poll(()=>frame.getByLabel('命令',{exact:true}).getAttribute('data-command-count')).toBe('4');
    await draft.fill('/display '+id);
    await draft.press('Control+Enter');
    await frame.getByText(id+' '+status,{exact:true}).waitFor();
  }
  await enter(sessionId);
  await after.click();
  await expect.poll(async()=>(await call(session)).runtimeConfig).toMatchObject({storyAfterExpanded:false});
  await run('foreign','unavailable');
  expect(await after.getAttribute('aria-expanded')).toBe('false');
  await run('note','accepted');
  await frame.getByText('查看笔记').waitFor();
  expect(await aside.getAttribute('aria-expanded')).toBe('false');
  await run('scene','accepted');
  await frame.getByText('查看场景').waitFor();
  await page.setViewportSize({width:375,height:780});
  await expect.poll(()=>frame.locator('.stage-reading').getAttribute('data-aside')).toBe('narrow');
  await run('scene','narrow');
  await page.setViewportSize({width:1180,height:800});
  await enter(sessionId);
  await aside.waitFor();
  expect(await aside.getAttribute('aria-expanded')).toBe('false');
  expect(await after.getAttribute('aria-expanded')).toBe('false');
  expect(requests.filter(r=>r.method==='PATCH'&&r.path===session)).toHaveLength(1);
  await aside.click();
  await after.click();
  await frame.locator('.stage-aside').getByRole('tab',{name:'首项',selected:true}).waitFor();
  await frame.locator('.stage-after').getByRole('tab',{name:'其他',selected:true}).waitFor();
  const stage=page.getByRole('button',{name:'会话面板',exact:true});
  await stage.click();await page.getByRole('switch',{name:'场景',exact:true}).click();await stage.click();
  await run('scene','unavailable');
  expect(errors).toEqual([]);
},40000);
