import {resolve} from 'node:path';
import {expect, it} from 'vitest';
import {browser,bundle} from '../fixtures/browser.js';

it.each([[1360,'neutral-gray'],[390,'warm-white']] as const)('shows run state descriptions and nested rules before a session exists at %i px', async (width,theme) => {
  const {page, webOrigin, errors, call} = await browser([], resolve('apps/server/dist/bootstrap'));
  await call('/worlds/import','POST',await bundle('inn'));
  await page.setViewportSize({width, height: 850});
  await page.addInitScript(id => localStorage.setItem('sr:appearance', JSON.stringify({id})), theme);
  await page.goto(webOrigin);
  await page.locator('html[data-theme-id="'+theme+'"]').waitFor();
  await page.getByText('小饭馆', {exact: true}).click();
  await page.locator('[data-world-section=state]').click();
  const group = page.locator('section[data-scope=run]');
  await group.getByRole('heading', {name: '轮次状态'}).waitFor();
  const info=group.getByRole('button',{name:'查看轮次状态说明'});
  await info.click();
  await group.getByRole('tooltip').waitFor();
  expect(await group.getByRole('tooltip').innerText()).toContain('建档和开始新轮次时不会自动保存轮次状态');
  for (const field of ['money', 'orders', 'inventory', 'reputation', 'isOpen', 'businessDay']) {
    expect(await group.getByText(field, {exact: true}).isVisible()).toBe(true);
  }
  await group.getByRole('button', {name: '展开inventory说明'}).click();
  await group.getByRole('tooltip').waitFor({state:'hidden'});
  await group.getByRole('button', {name: '展开inventory[]说明'}).click();
  await group.getByText('count', {exact: true}).waitFor();
  expect(await group.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
  expect(await page.getByText(/INVALID_STATE/).count()).toBe(0);
  expect(errors).toEqual([]);
});
