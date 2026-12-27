import {expect,it} from 'vitest';
import {browser} from '../fixtures/browser.js';
import {author} from '../fixtures/extensions/index.js';
import {installZip} from '../fixtures/plugins/index.js';

it('skips compiler assets without components and shares them across concurrent mounts',async()=>{
  const {page,stageOrigin,setup,enter,call,frame,errors}=await browser([],false);
  const {sessionId}=await setup();
  const compiler:string[]=[],wasm:string[]=[];
  page.on('request',request=>{
    const {origin,pathname}=new URL(request.url());
    if(origin!==stageOrigin)return;
    if(/^\/assets\/compiler-.*\.js$/.test(pathname))compiler.push(pathname);
    if(pathname==='/esbuild.wasm')wasm.push(pathname);
  });
  await enter(sessionId);
  await frame.getByLabel('输入消息').fill('草稿');
  expect(compiler).toHaveLength(0);
  expect(wasm).toHaveLength(0);
  await page.goto('about:blank');
  const components=['First','Second'].map(id=>({id,path:'components/'+id+'.tsx'}));
  const files=Object.fromEntries(components.map(({id,path})=>[path,'export default ()=> <p>'+id+'</p>']));
  await installZip(call,await author('test/loader',undefined,'',files,undefined,{
    components,slots:components.map(({id})=>({id,name:id,slot:'header',component:id})),
  }));
  await enter(sessionId);
  for(const {id} of components)await frame.getByText(id,{exact:true}).waitFor();
  expect(compiler).toHaveLength(1);
  expect(wasm).toHaveLength(1);
  expect(errors).toEqual([]);
},25000);
