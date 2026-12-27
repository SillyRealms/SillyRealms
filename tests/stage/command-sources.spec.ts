import {expect,it} from 'vitest';
import {resolve} from 'node:path';
import {browser,shippedGithub} from '../fixtures/browser.js';
import {installZip,pack} from '../fixtures/plugins/index.js';

function plugin(id:string,name:string,title:string,description:string){
  return pack({specVersion:'0.1',id,name,version:'1.0.0',ui:{
    components:[{id:'Entry',path:'components/Entry.tsx'}],
    slots:[{id:'command',name:title,slot:'header',component:'Entry'}],
  }},'',{'components/Entry.tsx':`import {useState} from 'react'
    import {useSRCommand} from '@sillyrealms/sdk'
    export default function Entry(){
      const [result,set]=useState('')
      useSRCommand({id:'draw',title:${JSON.stringify(title)},description:${JSON.stringify(description)},
        execute({rawArgs}){set('${id} '+rawArgs)}
      })
      return result?<output>{result}</output>:null
    }`});
}

for(const theme of ['warm-white','neutral-gray'])it('labels plugin commands and disambiguates IDs in '+theme,async()=>{
  const {frame,page,call,setup,enter,errors}=await browser([],true,resolve('apps/server/dist/bootstrap'));
  for(const {id} of await shippedGithub())await call('/plugins/'+id+'/enabled','PATCH',{enabled:false});
  const {sessionId}=await setup();
  await installZip(call,await plugin('demo/story','剧情插画','叙事插图','从当前剧情中提取镜头并绘制插画。'.repeat(12)));
  await installZip(call,await plugin('demo/portrait','角色工坊','角色立绘','绘制当前角色的半身像'));
  await installZip(call,await plugin('studio/portrait','角色工坊','角色立绘','保存一张角色立绘到画册'));
  const draft=frame.getByLabel('输入消息'),menu=frame.getByRole('listbox');
  const row=menu.getByRole('option',{name:/叙事插图/});
  await page.addInitScript(id=>localStorage.setItem('sr:appearance',JSON.stringify({id})),theme);
  await enter(sessionId);
  await expect.poll(()=>frame.getByRole('button',{name:'命令',exact:true}).getAttribute('data-command-count')).toBe('5');
  await draft.fill('/draw 特写');
  await row.waitFor();
  expect(await menu.getByRole('option').count()).toBe(3);
  await row.getByText('剧情插画',{exact:true}).waitFor();
  expect(await menu.getByText('角色工坊',{exact:true}).count()).toBe(2);
  expect(await menu.textContent()).not.toMatch(/demo\/|studio\//);
  for(const width of [1360,390,320]){
    await page.setViewportSize({width,height:844});
    await expect.poll(()=>row.evaluate(el=>{
      const text=el.children[0]!.getBoundingClientRect(),source=el.children[1]!.getBoundingClientRect();
      const detail=el.querySelector('small')!,box=el.getBoundingClientRect();
      return el.scrollWidth<=el.clientWidth&&text.right<source.left&&Math.abs(box.right-source.right-12)<1&&
        text.height<=23&&source.height<=23&&detail.scrollWidth>detail.clientWidth&&detail.clientWidth>0&&
        source.width>=60&&source.bottom<=box.bottom;
    })).toBe(true);
    if(process.env.SR_COMMAND_SHOTS)await menu.screenshot({path:process.env.SR_COMMAND_SHOTS+'/'+theme+'-'+width+'.png',animations:'disabled'});
  }
  await page.setViewportSize({width:1180,height:800});
  await draft.press('Escape');
  await draft.press('Control+Enter');
  await frame.getByText('请选择一个可用命令').first().waitFor();
  expect(await frame.locator('output').count()).toBe(0);
  await menu.getByRole('option',{name:/保存一张角色立绘到画册/}).click();
  await draft.press('Control+Enter');
  await frame.getByText('studio/portrait 特写',{exact:true}).waitFor();
  await draft.fill('/叙事插图 雨夜');
  await draft.press('Control+Enter');
  await frame.getByText('demo/story 雨夜',{exact:true}).waitFor();
  await draft.fill('/剧情插画');
  await row.click();
  await draft.press('End');
  await page.keyboard.insertText('近景');
  const panel=page.getByRole('button',{name:'会话面板',exact:true});
  await panel.click();await page.getByRole('switch',{name:'叙事插图',exact:true}).click();await panel.click();
  await expect.poll(()=>frame.getByRole('button',{name:'命令',exact:true}).getAttribute('data-command-count')).toBe('4');
  await draft.press('Control+Enter');
  await frame.getByText('请选择一个可用命令').first().waitFor();
  expect(await draft.textContent()).toContain('/draw 近景');
  expect(await frame.locator('output').allTextContents()).toEqual(['studio/portrait 特写']);
  expect(errors).toEqual([]);
},40000);
