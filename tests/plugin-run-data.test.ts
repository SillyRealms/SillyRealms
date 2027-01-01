import {expect,it} from 'vitest';
import {mounted,installAndEnable,pack,manifest,id} from './fixtures/plugins/index.js';
import {observer,input} from './fixtures/session-sources.js';

const code=`({
    variables(scope,ctx){return {name:ctx.runData&&ctx.mode===scope.mode?'demo':'missing'}},
    async dynamicContext(scope,ctx) {
      const {runData:data,mode}=ctx;
      if(mode!==scope.mode || ctx.pluginData.set) throw Error();
      const key='scene';
      const reject=async(fn)=>{try{await fn()}catch{return}throw Error('unexpected access')};
      const page=await data.page({key,limit:1});
      const last=page.items[0];
      const previous=last && await data.get({key,runId:last.runId});
      const result=content=>[{key:'example',title:'Example',retention:'temporary',content}];
      if(mode==='execute'){
        if(data.set || data.delete) throw Error();
        await reject(()=>data.get({key}));
        return result('read-'+previous.value.n);
      }
      await reject(()=>data.page({key,namespace:'world/x'}));
      await reject(()=>data.get({key,threadId:'other'}));
      await reject(()=>data.set({key,value:0,runId:scope.executionId}));
      if(last) await reject(()=>data.delete({key,runId:last.runId}));
      if(await data.get({key})!==null) throw Error();
      const row=await data.set({key,value:null,version:0});
      if(row.version!==1 || !(await data.delete({key,version:1})).deleted) throw Error();
      if((await data.delete({key})).deleted || await data.get({key})!==null) throw Error();
      await data.set({key,value:previous?.value??{n:0},version:0});
      await reject(()=>data.set({key,value:123,version:0}));
      await reject(()=>data.delete({key,version:2}));
      const current=await data.get({key,runId:scope.executionId});
      await data.set({key,value:{n:current.value.n+1},version:current.version});
      if(scope.input==='throw')throw Error();
      if(scope.input==='invalid')return [{key:'example',title:'Example',retention:'bad',content:'invalid'}];
      if(scope.input==='empty')return [];
      if(page.cursor){
        await reject(()=>data.page({key:'other',cursor:page.cursor}));
        const earlier=await data.page({key,cursor:page.cursor});
        if(earlier.items[0].value.n!==1 || earlier.cursor) throw Error();
      }
      return result('current-'+(await data.get({key})).value.n+'-more-'+!!page.cursor);
    },
    tools:{note(){},other(){}}
  ,
  hooks:{agentFinished(){}}
})`;

it('shares admitted Provider context data with its owner and keeps execute read-only',async()=>{
  const {plugins,open,thread,target,requests}=await mounted();
  await installAndEnable(plugins,await pack(manifest,code));
  const rt=open();
  const read=(runId:string)=>thread.runData(target,runId,'plugin/'+id).get('scene');
  let atAdmission;
  const first=await rt.run(input,{accepted:({runId})=>{atAdmission=read(runId);}});
  expect(atAdmission).toEqual({key:'scene',version:2,value:{n:1}});
  expect(thread.runData(target,first.runId,'plugin/other').get('scene')).toBeNull();
  expect(requests[0]!.messages[0]?.content).toBe('demo');
  expect(requests[0]!.messages.at(-2)?.content).toBe('current-1-more-false');
  expect(thread.history(target).reader.page({view:'full'}).items.map(e=>e.type)).toEqual(['message','message']);
  const second=await rt.run({agentId:'story',input:'empty'},observer);
  expect(read(second.runId)?.value).toEqual({n:2});
  const third=await rt.run(input,observer);
  expect(read(third.runId)?.value).toEqual({n:3});
  expect(requests.at(-1)!.messages.at(-2)?.content).toBe('current-3-more-true');
  const before=thread.tip(target);
  await rt.execute(input);
  expect(requests.at(-1)!.messages.at(-2)?.content).toBe('read-3');
  expect(thread.tip(target)).toEqual(before);
  expect(read(first.runId)?.value).toEqual({n:1});
},20000);

it('discards draft writes on thrown or invalid context before admission',async()=>{
  const {plugins,open,thread,target}=await mounted();
  await installAndEnable(plugins,await pack(manifest,code));
  for(const value of ['throw','invalid']){
    await expect(open().run({agentId:'story',input:value},observer)).rejects.toThrow();
    expect(thread.tip(target)).toBeNull();
  }
},20000);

it('retains successful variable operations across later failures and scopes writes to each phase',async()=>{
  const {plugins,open,thread,target,definition,requests}=await mounted();
  const body=`({
        async variables(scope,ctx){
        if(ctx.mode==='execute'){
          if(ctx.runData.set||ctx.runData.delete)throw Error();
          const page=await ctx.runData.page({key:'x',limit:1});
          const last=await ctx.runData.get({key:'x',runId:page.items[0].runId});
          try{await ctx.runData.get({key:'x'});return {name:'should reject'}}catch{}
          return {name:last.value};
        }
        await ctx.runData.set({key:'x',value:'A',version:0});
        if(scope.input==='variable')throw Error();
        if(scope.input==='bad-variable')return {bad:true};
        return {name:'ok'};
      },
      async dynamicContext(scope,ctx){
        if(ctx.mode==='execute')return [];
        const {version}=await ctx.runData.get({key:'x'});
        if(scope.input==='delete')await ctx.runData.delete({key:'x',version});
        else await ctx.runData.set({key:'x',value:'B',version});
        if(scope.input==='invalid')return [null];
        if(scope.input!=='empty'&&scope.input!=='delete')throw Error();
        return [];
      },tools:{note(){},other(){}}
    ,hooks:{agentFinished(){}}
  })`;
  await installAndEnable(plugins,await pack(manifest,body));
  for(const value of ['variable','bad-variable','throw','invalid','delete','empty']){
    if(!['delete','empty'].includes(value)){
      await expect(open().run({agentId:'story',input:value},observer)).rejects.toThrow();
      expect(thread.tip(target)).toBeNull();
      continue;
    }
    const result=await open().run({agentId:'story',input:value},observer);
    const row=thread.runData(target,result.runId,'plugin/'+id).get('x');
    expect(row).toEqual(value==='delete'?null:{key:'x',value:value==='empty'?'B':'A',version:value==='empty'?2:1});
  }
  definition.instructions=[{id:'i',content:'<%- variables["demo/test"].name %>'}];
  await open().execute(input);
  expect(requests.at(-1)!.messages[0]?.content).toBe('B');
},20000);

it('commits a variable-only plugin on admission when the main model fails',async()=>{
  const {plugins,open,thread,target,services}=await mounted();
  const meta={...manifest,runtime:{entry:'quickjs',path:'runtime/main.js',variables:['name']}};
  await installAndEnable(plugins,await pack(meta,"({async variables(_,ctx){await ctx.runData.set({key:'x',value:1});return {name:'ok'}}})"));
  const bind=services.bindText;
  services.bindText=async(...args)=>({...await bind(...args),async request(){throw Error('MODEL_FAILED');}});
  const run=await open().run(input,observer);
  expect(run.status).toBe('stopped');
  expect(thread.runData(target,run.runId,'plugin/'+id).get('x')).toMatchObject({version:1,value:1});
});

it('commits a valid QuickJS draft even if every candidate is already in effective history',async()=>{
  const {plugins,open,thread,target,requests}=await mounted();
  await installAndEnable(plugins,await pack(manifest,code.replace("retention:'temporary'","retention:'history',dedup:true")));
  const rt=open();
  await rt.run(input,observer);
  const next=await rt.run(input,observer);
  expect(thread.runData(target,next.runId,'plugin/'+id).get('scene')?.value).toEqual({n:2});
  expect(thread.history(target).reader.page({view:'effective',type:'context',provider:{providerType:'plugin',providerId:id}}).items).toHaveLength(1);
  expect(JSON.stringify(requests.at(-1)?.messages)).not.toContain('current-2');
});
