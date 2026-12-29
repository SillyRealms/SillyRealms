import {expect,it} from 'vitest';
import {browser} from '../fixtures/browser.js';

it('opens an unsaved template with a blank name and persists a separate preset only on save',async()=>{
  const {page,webOrigin,call,requests,errors}=await browser();
  const base='/agent-definitions';
  const template=await call(base+'/template');
  await page.goto(webOrigin+'/?page=agent-definitions&id=narrative');
  await page.locator('input[data-definition="narrative"]').waitFor();
  await page.getByRole('button',{name:'新建',exact:true}).click();
  const name=page.locator('input[data-definition="draft"]');
  expect(await name.inputValue()).toBe('');
  expect(requests.some(r=>r.path===base+'/template'&&r.method==='GET')).toBe(true);
  expect(requests.some(r=>r.path===base&&r.method==='POST')).toBe(false);
  await name.fill('我的模板副本');
  await page.getByText('保存',{exact:true}).click();
  const saved=page.locator('input[data-definition]:not([data-definition="draft"])');
  await saved.waitFor();
  const id=await saved.getAttribute('data-definition');
  expect(id).not.toBe('narrative');
  expect((await call(base+'/items/'+id)).definition).toEqual({...template,id,name:'我的模板副本'});
  expect(errors).toEqual([]);
});

it('retries a failed template request and discards a new draft without writing it',async()=>{
  const {page,webOrigin,requests}=await browser();
  await page.goto(webOrigin+'/?page=agent-definitions&id=narrative');
  const original=page.locator('input[data-definition="narrative"]');
  await original.waitFor();
  await page.route('**/agent-definitions/template',route=>route.abort(),{times:1});
  await page.getByRole('button',{name:'新建',exact:true}).click();
  await page.getByRole('button',{name:'重试',exact:true}).click();
  await page.locator('input[data-definition="draft"]').fill('未保存');
  await page.locator('aside strong').filter({hasText:'标准叙事'}).click();
  await page.getByRole('button',{name:'放弃修改',exact:true}).click();
  await original.waitFor();
  expect(requests.some(r=>r.path==='/agent-definitions'&&r.method==='POST')).toBe(false);
});
