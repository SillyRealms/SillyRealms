import {expect,it} from 'vitest';
import {service} from './fixtures/server.js';
import {modelServer} from './fixtures/model-server.js';
import {installZip,manifest,pack,script,noHooks} from './fixtures/plugins/index.js';

it('filters QuickJS history and restricts current context metadata and detail to session management',async()=>{
  const model=await modelServer('ok','ok','ok');
  let allowed=true;
  const {setup,call,request}=await service(model.url,async()=>allowed);
  const {session,runs}=await setup();
  const main=session+'/threads/main',list=main+'/contexts';
  const source=script.replace('dynamicContext(scope,ctx)', 'async dynamicContext(scope,ctx)').replace("return [{key:'example'",`
    const page=await ctx.history.page({view:'effective',type:'context',provider:{providerType:'plugin',providerId:scope.providerId},limit:1});
    const full=await ctx.history.page({view:'full',type:'context',provider:{providerType:'plugin',providerId:scope.providerId}});
    const previous=full.items[0];
    if(previous&&(previous.payload.message.role!=='user'||previous.payload.title!=='Example'||
      previous.payload.detail!=='example'||previous.provider.providerId!==scope.providerId))throw Error('invalid projection');
    return [{dedup:page.items.length>0,key:'example'`);
  await installZip(call,await pack({...manifest,runtime:{...manifest.runtime,hooks:undefined}},noHooks(source)));
  const run=(input:string,path=runs)=>call(path,'POST',{agentId:'plugin:demo/test#story',input});
  await run('first');
  const {items:[row],providerNames}=await call(list);
  expect(providerNames).toEqual([{providerType:'plugin',providerId:'demo/test',name:'Demo'}]);
  expect(row).toEqual({entryId:expect.any(String),runId:expect.any(String),timestamp:expect.any(Number),
    provider:{providerType:'plugin',providerId:'demo/test'},key:'example',title:'Example'});
  const detail=list+'/'+row.entryId;
  await run('next');
  expect((await call(list)).items).toEqual([row]);
  expect(await call(detail)).toEqual({entryId:row.entryId,title:'Example',content:'data-first',detail:'example'});
  expect(JSON.stringify(model.requests)).not.toContain('data-next');
  await call(session+'/threads','POST',{id:'side'});
  const side=session+'/threads/side';
  await run('elsewhere',side+'/runs');
  expect((await call(side+'/contexts')).items).toHaveLength(1);
  await expect(call(side+'/contexts/'+row.entryId)).rejects.toThrow('RECORD_NOT_FOUND');
  for(const path of [list,detail]){
    expect((await request(path,'GET',undefined,{'X-SR-Binding':'fake'})).status).toBe(403);
    await expect(call(path+'?key=example')).rejects.toThrow('INVALID_REQUEST');
    allowed=false;
    await expect(call(path)).rejects.toThrow('SESSION_FORBIDDEN');
    allowed=true;
  }
  await call(runs+'/tail','DELETE');
  expect((await call(list)).items).toEqual([row]);
  await call(runs+'/tail','DELETE');
  expect(await call(list)).toMatchObject({items:[],providerNames:[]});
  await expect(call(detail)).rejects.toThrow('RECORD_NOT_FOUND');
  const plugin=(await call('/plugins')).items.find((item:{id:string})=>item.id==='demo/test');
  await call('/plugins/demo/test/uninstall','POST',{installationRevision:plugin.installationRevision,deleteData:false});
  expect(await call(side+'/contexts')).toMatchObject({providerNames:[{providerType:'plugin',providerId:'demo/test',name:'demo/test'}],
    items:[{provider:{providerType:'plugin',providerId:'demo/test'},title:'Example'}]});
});
