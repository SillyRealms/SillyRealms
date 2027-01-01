import {expect,it,vi} from 'vitest';
import {pluginSpec,type PluginManifest} from '@sillyrealms/contracts/plugin';
import {createScript} from '../../infra/script/index.js';
import {inspectScript} from '../plugins/index.js';
import {pluginProvider} from './capabilities.js';
import type {PluginDataAPI} from '@sillyrealms/contracts/plugin';

it('allows empty or partial variables and rejects undeclared keys only when the handler returns them',async()=>{
  const manifest:PluginManifest={
    id:'test/weather',name:'Weather',specVersion:pluginSpec,version:'1.0.0',
    runtime:{entry:'quickjs',path:'runtime/main.js',variables:['city','weather']},
  };
  const script=`({variables({input}){
    if(input==='empty')return {};
    if(input==='extra')return {city:'New York',extra:1};
    return {weather:{value:'rain',details:null}};
  }})`;
  const signal=new AbortController().signal;
  await inspectScript({manifest,script},signal);
  const vm=createScript(script);
  try{
    const source=pluginProvider({manifest,skills:[],view:{list:vi.fn(),chunks:vi.fn()},components:vi.fn()},vm,
      {get:vi.fn(),list:vi.fn(),set:vi.fn(),delete:vi.fn()},'v1');
    const target={sessionId:'session',runtimeConfig:{agentId:'a',apiModelConfigId:null,thinkingLevel:null}};
    const binding={mode:'execute',threadId:'main',executionId:'test',signal,
      need:{includeVariables:true,includeContext:false,toolNames:[]}} as const;
    const {provider}=await source.bind!(target,binding);
    const read=(input:string)=>provider!.variables!({input,mode:binding.mode,executionId:binding.executionId,signal,
      definition:{id:'a',name:'A'},model:{id:'m',contextWindow:1024,maxTokens:512,reasoning:false}});
    await expect(read('empty')).resolves.toEqual({});
    await expect(read('partial')).resolves.toEqual({weather:{value:'rain',details:null}});
    await expect(read('extra')).rejects.toMatchObject({message:'UNDECLARED_VARIABLE',
      packageField:'test/weather.manifest.json.runtime.variables',exportName:'extra',reason:'undeclared'});
  }finally{await vm.close();}
});

function probe(get:PluginDataAPI['get']){
  const manifest:PluginManifest={
    id:'test/weather',name:'Weather',specVersion:pluginSpec,version:'1.0.0',
    runtime:{entry:'quickjs',path:'runtime/main.js',tools:[{name:'lookup',title:'Weather',description:'Forecast'}]},
  };
  const script=createScript(`({tools:{async lookup(args,scope,ctx){
    if('input' in scope||'definition' in scope||'messages' in scope||'target' in scope) throw Error('scope leaked');
    if(ctx.history||ctx.agent||ctx.runData||ctx.pluginData.set||ctx.pluginData.delete||ctx.state?.update) throw Error('write leaked');
    if(ctx.mode!==scope.mode||ctx.mode!=='complete'||scope.providerId!=='test/weather') throw Error('wrong source');
    await ctx.pluginData.get({scope:'settings',scopeId:'global',key:'units'});
    if(ctx.sessionId){
      const blocked=await Promise.allSettled([
        ctx.state.latestRunSnapshot(),ctx.state.previousRunSnapshot({threadId:'main',runId:'r'}),
      ]);
      if(blocked.some(result=>result.status!=='rejected'))throw Error('thread leaked');
      return {text:await ctx.state.query({scope:'session'})};
    }
    if(ctx.state||ctx.runtimeConfig||ctx.world!==null) throw Error('unbound target');
    return {text:'standalone'};
  }}})`);
  const source=pluginProvider({manifest,skills:[],view:{list:vi.fn(),chunks:vi.fn()},components:vi.fn()},script,
    {get,list:vi.fn(),set:vi.fn(),delete:vi.fn()},'instance');
  const instance=new AbortController(),signal=new AbortController().signal;
  const scope={mode:'complete',executionId:'temp',signal,model:{id:'m',contextWindow:1024,maxTokens:512,reasoning:false}} as const;
  const query=vi.fn(()=>'bound'),update=vi.fn();
  const latestRunSnapshot=vi.fn(()=>{throw Error('THREAD_REQUIRED');});
  const previousRunSnapshot=vi.fn(()=>{throw Error('THREAD_REQUIRED');});
  async function tools(sessionId?:string){
    const target=sessionId?{sessionId,runtimeConfig:{agentId:'a',apiModelConfigId:null,thinkingLevel:null}}:undefined;
    const {provider}=source.bind!(target,{mode:'complete',executionId:'temp',signal,instanceSignal:instance.signal,
      ...sessionId&&{state:{query,latestRunSnapshot,previousRunSnapshot,update}},
      need:{includeVariables:false,includeContext:false,toolNames:['lookup']}});
    return provider!.tools!(scope);
  }
  return {script,instance,signal,query,latestRunSnapshot,previousRunSnapshot,update,tools};
}

it('exposes only granted session reads to complete tools and never forwards prompt data',async()=>{
  const get=vi.fn(async()=>null);
  const {script,signal,query,latestRunSnapshot,previousRunSnapshot,update,tools}=probe(get);
  try{
    expect(await (await tools())[0]!.execute({},signal,'a')).toEqual({text:'standalone'});
    expect(query).not.toHaveBeenCalled();
    expect(await (await tools('s'))[0]!.execute({},signal,'b')).toEqual({text:'bound'});
    expect(query).toHaveBeenCalledExactlyOnceWith({target:{scope:'session'}});
    expect(latestRunSnapshot).toHaveBeenCalledExactlyOnceWith({});
    expect(previousRunSnapshot).toHaveBeenCalledExactlyOnceWith({threadId:'main',runId:'r'});
    expect(update).not.toHaveBeenCalled();
    expect(get).toHaveBeenCalledTimes(2);
  }finally{await script.close();}
});

it('aborts in-flight tool work when its leased instance is revoked',async()=>{
  let reached!:()=>void;
  const ready=new Promise<void>(resolve=>{reached=resolve;});
  const {script,instance,signal,tools}=probe(()=>new Promise(()=>reached()));
  try{
    const tool=(await tools())[0]!;
    const cancelled=expect(tool.execute({},signal,'a')).rejects.toThrow('SCRIPT_CANCELLED');
    await ready;
    instance.abort();
    await cancelled;
    expect(script.pending).toBe(0);
    expect(signal.aborted).toBe(false);
  }finally{await script.close();}
});
