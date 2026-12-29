import {expect,it,vi} from 'vitest';
import {pluginSpec,type PluginManifest} from '@sillyrealms/contracts/plugin';
import {createScript} from '../../infra/script/index.js';
import {inspectScript} from '../plugins/index.js';
import {pluginProvider} from './capabilities.js';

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
