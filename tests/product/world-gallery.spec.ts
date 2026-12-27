import {expect,it} from 'vitest';
import {browser} from '../fixtures/browser.js';
import {card} from '../fixtures/world.js';

it('keeps world cards stable while changing columns and preserves the mobile pair',async()=>{
  const {page,call,webOrigin,errors}=await browser([]);
  for(let i=0;i<5;i++)await call('/worlds/import','POST',card('layout-'+i));
  await page.setViewportSize({width:1240,height:860});
  await page.goto(webOrigin+'/#/worlds');
  const cards=page.locator('.sr-world-card');
  await cards.nth(4).waitFor();
  await cards.first().evaluate(el=>Promise.all(el.parentElement!.getAnimations({subtree:true}).map((a:{finished:Promise<unknown>})=>a.finished)));
  for(const collapse of [true,false]){
    const result=await page.locator('button[data-sidebar-toggle]').evaluate(async toggle=>{
      const document=toggle.ownerDocument,view=document.defaultView!;
      const first=document.querySelector('.sr-world-card')!,grid=first.parentElement!;
      const frames=new Set<string>();
      const sample=()=>{
        const {width,height}=first.getBoundingClientRect();
        frames.add([width,height].join('x'));
      };
      sample();
      toggle.click();
      const shell=document.querySelector('#sr-sidebar')!.parentElement!;
      do{
        await new Promise<void>(done=>view.requestAnimationFrame(()=>done()));
        sample();
      }while(shell.getAnimations().length);
      return {sizes:[...frames],columns:view.getComputedStyle(grid).gridTemplateColumns.split(' ').length,
        retained:first===grid.firstElementChild};
    });
    expect(result).toEqual({sizes:['248x372'],columns:collapse?4:3,retained:true});
  }
  await page.emulateMedia({reducedMotion:'reduce'});
  await page.setViewportSize({width:390,height:844});
  await expect.poll(()=>cards.first().evaluate(el=>el.ownerDocument.defaultView!.getComputedStyle(el.parentElement!).gridTemplateColumns.split(' ').length)).toBe(2);
  expect(await cards.first().evaluate(el=>el.parentElement!.scrollWidth<=el.parentElement!.clientWidth)).toBe(true);
  expect(errors).toEqual([]);
});
