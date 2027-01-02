import {ZipFile,createPlugins,createPluginRuntime,pluginSchema,createSessionRuntime} from '@sillyrealms/server/testing';
import {buffer} from 'node:stream/consumers';
import {onTestFinished} from 'vitest';
import {environment} from '../session-sources.js';
import {standard} from '../model-credentials.js';

export const id='demo/test';
export const manifest={specVersion:"0.4",id,version:'1.0.0',name:'Demo',pages:{settings:'components/Setting.tsx'},
  ui:{components:[{id:'Demo',path:'components/Scene.tsx'}],
    slots:[{id:'demo',name:'Demo',slot:'header',component:'Demo'}]},
  agents:[{id:'story',path:'agents/story.json',install:true}],
  runtime:{entry:'quickjs',path:'runtime/main.js',variables:['name'],dynamicContext:true,tools:[
    {name:'note',title:'记录',description:'Save note',arguments:{}},{name:'other',title:'其他',description:'Other tool',arguments:{}}],
    hooks:['agentFinished']}};
export const script=`({
    async variables(scope,ctx){
      const values=await ctx.history.recent(2);
      if(typeof process!=='undefined'||typeof require!=='undefined'||typeof fetch!=='undefined'||ctx.pluginData.set||ctx.agent||ctx.events)throw Error();
      if('provider' in ctx.runtimeConfig||'ui' in ctx.runtimeConfig||'observationEnabled' in ctx.runtimeConfig||ctx.world===undefined)throw Error();
      return {name:'test-'+values.length};
    },
    dynamicContext(scope,ctx) {
      if(ctx.pluginData.delete||ctx.agent||ctx.events||scope.providerId!=='demo/test')throw Error();
      return [{key:'example',title:'Example',retention:'history',content:'data-'+scope.input,detail:'example'}];
    },
    tools:{
      async note(args,scope,ctx){
        const target={scope:'notes',scopeId:ctx.sessionId};
        const addr={...target,key:'k'};
        if(ctx.agent||ctx.events||ctx.mode!==scope.mode)throw Error();
        if(ctx.mode!=='run'){
          if(ctx.pluginData.set||ctx.pluginData.delete||'input' in scope||'messages' in scope)throw Error();
          return {text:'readonly-'+(await ctx.pluginData.list(target)).items.length};
        }
        const prior=await ctx.pluginData.get(addr);
        const item=await ctx.pluginData.set({...addr,value:scope.input,
          ...prior&&{ifMatch:{id:prior.id,version:prior.version}}});
        const rows=await ctx.pluginData.list(target);
        if(rows.items[0].version!==item.version)throw Error();
        if(scope.input==='fail')throw Error('after commit');
        if(scope.input==='delete')await ctx.pluginData.delete(addr);
        if(scope.input==='fake')return {text:'obsolete',references:[{refId:'item'}]};
        return {text:'saved-'+(prior?.version??0),data:{id:'item'}};
      },
      other(){throw Error('not selected')}
    },
  hooks:{agentFinished(param,ctx){
    const writable=ctx.execution.mode==='run'&&param.status==='completed';
    if(ctx.agent||!ctx.pluginData.set||!!ctx.runData?.set!==writable||ctx.history||ctx.sessionId!==ctx.execution.sessionId)throw Error();
    return {deny:true};
  }}
})`;
export function pack(meta:unknown=manifest,code=script,files:Record<string,string>={}){
  const zip=new ZipFile();
  const body=buffer(zip.outputStream);
  for(const [file,text] of Object.entries({'manifest.json':JSON.stringify(meta),'runtime/main.js':code,
    'agents/story.json':JSON.stringify({...standard,id:'story',plugins:[id]}),
    'components/Scene.tsx':"import Widget from './Widget';export default Widget;",
    'components/Setting.tsx':"import Widget from './Widget';export default Widget;",
    'components/Widget.tsx':'export default ()=>null;',...files}))zip.addBuffer(Buffer.from(text),file);
  zip.end();
  return body;
}
export async function mounted(afterInstall?:()=>void,registration:Parameters<typeof createPlugins>[3]={}){
  const env=await environment();
  const {db,presets,deps,runtime,definition,services}=env;
  db.exec(pluginSchema);
  const attach=(r:ReturnType<typeof createSessionRuntime>)=>createPlugins(db,deps.root,createPluginRuntime(r,(...args)=>{presets.install(...args);afterInstall?.();}),{preset:presets.impact,...registration});
  const plugins=attach(runtime);
  env.catalog.packageAgent=plugins.packageAgent;
  services.pluginStatus=plugins.status;
  services.displayOrder=plugins.displayOrder;
  services.uiFailures=plugins.uiFailures;
  // As in the host, stop outstanding work before waiting for retired workers to drain.
  onTestFinished(async()=>{await runtime.close();await plugins.close();});
  definition.instructions=[{id:'node',content:'<%- variables["demo/test"].name %>'}];
  definition.plugins=[id];
  definition.context={maxContextTokens:90000,maxOutputTokens:128};
  const original=services.bindText;
  services.bindText=async(...args)=>({...await original(...args),contextWindow:100000});
  return {...env,plugins,attach};
}

export const quest='demo/quest',peer='demo/peer';
export function mismatchedPack(id:string){
  return pack({specVersion:"0.4",id,version:'1.0.2',name:id,runtime:{entry:'quickjs',path:'runtime/main.js',
    hooks:['agentFinished']}},'({hooks:{completed(){}}})');
}
export function completedPack(id:string,body:string,methods?:{variables?:string;dynamicContext?:string},version='1.0.0'){
  const declaration=methods&&{...methods.variables&&{variables:['name']},...methods.dynamicContext&&{dynamicContext:true}};
  const code=methods?Object.values(methods).join(',')+',':'';
  return pack({id,name:id,specVersion:"0.4",version,runtime:{entry:'quickjs',path:'runtime/main.js',
    ...declaration,hooks:['agentFinished']}},'({'+code+'hooks:{async "agentFinished"(param,ctx){'+body+'}}})');
}

export const storyId='plugin:demo/quest#story';
export function storyPack(body:string,plugins=[quest],instructions=['Start']){
  return pack({id:quest,name:'Quest',version:'1.0.0',specVersion:"0.4",agents:manifest.agents,
    runtime:{entry:'quickjs',path:'runtime/main.js',hooks:['agentFinished'],dynamicContext:true}},
    '({dynamicContext(){return [{key:"example",title:"Example",retention:"temporary",content:"temporary hint"}]},hooks:{async "agentFinished"(param,ctx){'+body+'}}})',
    {'agents/story.json':JSON.stringify({...standard,id:'story',instructions:instructions.map((content,i)=>({id:'i'+i,content})),plugins,
      context:{maxContextTokens:20000,maxOutputTokens:128}})});
}

export async function installZip(call:Awaited<ReturnType<typeof import('../server.js').service>>['call'],zip:Uint8Array){
  const {installId}=await call('/plugins/inspect','POST',zip);
  const {item}=await call('/plugins/install','POST',{installId});
  if(!item.enabled)await call('/plugins/'+item.id+'/enabled','PATCH',{enabled:true});
}

export async function installAndEnable(plugins:ReturnType<typeof createPlugins>,zip:Uint8Array){
  const result=await plugins.install(zip);
  return result.enabled?result:plugins.enabled(result.id,true);
}

export function noHooks(source=script){
  return source.slice(0,source.lastIndexOf(',\n  hooks:'))+'})';
}
