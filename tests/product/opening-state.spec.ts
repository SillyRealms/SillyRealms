import {expect,it} from 'vitest';
import {browser} from '../fixtures/browser.js';
import {card,runCard} from '../fixtures/world.js';

it.each([[1280,'warm-white'],[360,'neutral-gray']] as const)('previews the selected opening without creating a session at %i px in %s',async(width,theme)=>{
  const {page,webOrigin,call,requests,errors}=await browser([]);
  const world=runCard('market');
  const run={money:0,marketClosed:false,bag:{items:[{name:'青菜',count:3}]}};
  const openings=[
    {...world.data.openings[0],name:'清晨出摊',userCharacterIds:['me','other'],content:'天刚亮，摊前已经排起了队。',state:{run}},
    {...world.data.openings[0],id:'late',name:'傍晚收摊',content:'最后一位顾客已经离开。'},
  ];
  await call('/worlds/import','POST',{...world,data:{...world.data,name:'集市一日',openings}});
  await page.setViewportSize({width,height:812});
  await page.addInitScript(id=>localStorage.setItem('sr:appearance',JSON.stringify({id})),theme);
  const shot=async(name:string)=>{
    if(process.env.SR_OPENING_SHOTS)await page.screenshot({animations:'disabled',path:process.env.SR_OPENING_SHOTS+'/'+name+'-'+width+'.png'});
  };
  await page.goto(webOrigin);
  await page.locator('html[data-theme-id="'+theme+'"]').waitFor();
  await page.getByText('集市一日',{exact:true}).click();
  await page.locator('[data-world-section=openings]').click();
  const preview=page.locator('[data-action=opening-state]');
  const create=page.locator('[data-action=create-session]');
  await preview.waitFor();
  expect(await preview.innerText()).toBe('开局状态');
  const left=(await preview.boundingBox())!,right=(await create.boundingBox())!;
  expect(left.x+left.width).toBeLessThanOrEqual(right.x);
  expect(Math.abs(left.y+left.height/2-right.y-right.height/2)).toBeLessThan(2);
  expect(right.x+right.width).toBeLessThanOrEqual(width);
  const roles=page.getByRole('combobox',{name:/可选角色/});
  if(width<760){
    await roles.click();
    await page.getByRole('option',{name:'Other'}).click();
  }
  await shot('buttons');

  const dialog=page.getByRole('dialog',{name:'开局轮次初始值'});
  async function inspect(money:number,closed:boolean,item:string){
    await preview.click();
    await dialog.waitFor();
    expect(await dialog.locator('input,textarea,select,[contenteditable=true],[role=switch]').count()).toBe(0);
    for(const value of ['money','marketClosed','stallId',String(money),String(closed)]){
      expect(await dialog.getByText(value,{exact:true}).isVisible()).toBe(true);
    }
    expect(await dialog.getByText(/^"?001"?$/).isVisible()).toBe(true);
    expect(await dialog.getByText(/^(hp|night)$/).count()).toBe(0);
    const bag=dialog.getByRole('button',{name:'展开bag',exact:true});
    expect(await bag.getAttribute('aria-expanded')).toBe('false');
    expect(await dialog.getByText(item).isVisible()).toBe(false);
    if(!money)await shot('dialog');
    await bag.click();
    await dialog.getByRole('button',{name:'展开bag.items',exact:true}).click();
    await dialog.getByRole('button',{name:/^(展开|查看)bag\.items\[0\]$/}).click();
    await dialog.getByText(item).waitFor();
    expect(await dialog.locator('[data-modal-body]').evaluate(el=>el.scrollWidth<=el.clientWidth+1)).toBe(true);
  }
  await inspect(0,false,'青菜');
  await shot('nested');
  await page.keyboard.press('Escape');
  await dialog.waitFor({state:'hidden'});
  if(width<760)expect(await roles.innerText()).toContain('Other');
  await page.getByRole('button',{name:'下一个开局'}).click();
  await page.getByRole('heading',{name:'傍晚收摊'}).waitFor();
  await inspect(500,true,'番茄');
  await dialog.getByRole('button',{name:'关闭弹窗'}).click();
  await dialog.waitFor({state:'hidden'});
  expect(await create.isEnabled()).toBe(true);
  expect(requests.filter(r=>r.method==='POST'&&r.path==='/world-sessions')).toEqual([]);
  expect(errors).toEqual([]);
},25000);

it('hides the preview when only global and session state exist',async()=>{
  const {page,webOrigin,call,errors}=await browser([]);
  await call('/worlds/import','POST',card('plain','普通开局'));
  await page.goto(webOrigin);
  await page.getByText('普通开局',{exact:true}).click();
  await page.locator('[data-world-section=openings]').click();
  await page.locator('[data-action=create-session]').waitFor();
  expect(await page.locator('[data-action=opening-state]').count()).toBe(0);
  expect(errors).toEqual([]);
});

it('returns to the expanded list after viewing a later item on a narrow screen',async()=>{
  const {page,webOrigin,call,errors}=await browser([]);
  const world=runCard('market');
  const items=Array.from({length:51},(_,index)=>({name:'ingredient-'+index,count:index}));
  const openings=world.data.openings.map(opening=>({...opening,state:{run:{bag:{items}}}}));
  await call('/app-settings','PATCH',{locale:'en'});
  await call('/worlds/import','POST',{...world,data:{...world.data,openings}});
  await page.setViewportSize({width:375,height:812});
  await page.goto(webOrigin);
  await page.getByText('market',{exact:true}).click();
  await page.locator('[data-world-section=openings]').click();
  await page.getByRole('button',{name:'Initial state'}).click();
  const dialog=page.getByRole('dialog');
  const button=(name:string)=>dialog.getByRole('button',{name,exact:true});
  await button('Expand bag').click();
  await button('Expand bag.items').click();
  const last=button('View bag.items[50]');
  expect(await last.count()).toBe(0);
  await button('Show more (1 remaining)').click();
  await last.click();
  await dialog.getByText('ingredient-50').waitFor();
  await button('Back to items').click();
  await last.waitFor();
  expect(await dialog.locator('[data-modal-body]').evaluate(el=>el.scrollTop)).toBeGreaterThan(0);
  expect(errors).toEqual([]);
});
