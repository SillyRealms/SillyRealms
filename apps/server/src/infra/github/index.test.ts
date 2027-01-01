import {mkdtemp,rm,mkdir,readFile,symlink,writeFile,readdir} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {expect,it,onTestFinished,vi} from 'vitest';
import {createGitHub,fresh} from './index.js';

const endpoint='https://api.github.com/repos/example/repo/releases/latest';
async function setup(){
  const root=await mkdtemp(join(tmpdir(),'sr-github-'));
  const now=1_800_000_000_000;
  const clock=vi.spyOn(Date,'now').mockReturnValue(now);
  const transport=vi.spyOn(globalThis,'fetch');
  onTestFinished(async()=>{clock.mockRestore();transport.mockRestore();await rm(root,{recursive:true,force:true});});
  return {root,now,clock,transport,client:createGitHub(root)};
}

it('expires only after 24 hours and invalidates future timestamps',async()=>{
  const {now}=await setup();
  expect([1,0,-86399999,-86400000,-86400001].map(delta=>fresh(now+delta))).toEqual([false,true,true,true,false]);
});

it('uses the later deadline through a restart and preserves the last successful response',async()=>{
  const {now,clock,root,transport,client}=await setup();
  transport.mockResolvedValueOnce(Response.json({id:42},{headers:{'x-ratelimit-remaining':'0','x-ratelimit-reset':String(now/1000+10)}}));
  expect(await (await client.request(endpoint)).json()).toEqual({id:42});
  const reopened=createGitHub(root);
  await expect(reopened.request(endpoint)).rejects.toThrow('GITHUB_RATE_LIMIT');
  expect(transport).toHaveBeenCalledTimes(1);
  clock.mockReturnValue(now+10_000);
  transport.mockResolvedValueOnce(new Response('',{status:403,headers:{'retry-after':'90','x-ratelimit-remaining':'0','x-ratelimit-reset':String(now/1000+60)}}));
  await expect(reopened.request(endpoint)).rejects.toThrow('GITHUB_RATE_LIMIT');
  expect(reopened.retryAt()).toBe(now+100_000);
  clock.mockReturnValue(now+100_001);
  transport.mockResolvedValueOnce(Response.json([]));
  expect((await reopened.request(endpoint)).ok).toBe(true);
  expect(createGitHub(root).retryAt()).toBeUndefined();
});

it('distinguishes forbidden responses from secondary rate limits and backs off on repeated failures',async()=>{
  const {client,now,clock,transport}=await setup();
  transport.mockResolvedValueOnce(Response.json({message:'Forbidden'},{status:403}));
  const denied=await client.request(endpoint);
  expect(denied.status).toBe(403);
  expect(denied.body?.locked).toBe(false);
  expect(client.retryAt()).toBeUndefined();
  const body=new ReadableStream({start(controller){
    controller.enqueue(new TextEncoder().encode('You have exceeded a secon'));
    controller.enqueue(new TextEncoder().encode('dary rate limit.'));
    controller.close();
  }});
  transport.mockResolvedValueOnce(new Response(body,{status:403}));
  await expect(client.request(endpoint)).rejects.toThrow('GITHUB_RATE_LIMIT');
  expect(client.retryAt()).toBe(now+60_000);
  clock.mockReturnValue(now+60_000);
  transport.mockResolvedValueOnce(new Response(null,{status:429}));
  await expect(client.request(endpoint)).rejects.toThrow('GITHUB_RATE_LIMIT');
  expect(client.retryAt()).toBe(now+180_000);
});

it('isolates bad files, cleans orphan entries and refuses redirected cache directories',async()=>{
  const {root,client}=await setup();
  const folder=join(root,'.runtime','updates');
  const errors=vi.spyOn(console,'error').mockImplementation(()=>{});
  onTestFinished(()=>{errors.mockRestore();});
  client.files.plugin('sample/a').write({id:'a'});
  client.files.plugin('sample/b').write({id:'b'});
  await writeFile(join(folder,'app.json'),'{');
  expect(client.files.app.read()).toBeUndefined();
  client.files.prune(['sample/a']);
  expect(client.files.plugin('sample/a').read()).toEqual({id:'a'});
  expect(await readdir(join(folder,'plugins'))).toHaveLength(1);
  await rm(join(folder,'plugins'),{recursive:true});
  await mkdir(join(root,'other'));
  await symlink(join(root,'other'),join(folder,'plugins'),'junction');
  client.files.plugin('sample/a').write({id:'x'});
  expect(await readdir(join(root,'other'))).toHaveLength(0);
  expect(await readFile(join(folder,'app.json'),'utf8')).toBe('{');
});
