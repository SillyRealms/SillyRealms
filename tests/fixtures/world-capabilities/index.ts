import {createWorldProvider,createSessionRuntime} from '@sillyrealms/server/testing';
import {onTestFinished} from 'vitest';
import {world} from '../world.js';
import {textConfig} from '../model-credentials.js';
import type {Query} from '../session-sources.js';
import {narrative} from './narrative.js';

export async function setup(){
  const base=await world();
  const {settings,models,sessions,thread,read,store}=base;
  await models.create(textConfig);
  const definition=structuredClone(narrative);
  const requests:Query[]=[],steps:string[][]=[];
  const params={language:'中文',during:(_q:Query)=>{},fail:false};
  const worldProvider=createWorldProvider(store,narrative.instructions);
  const runtime=createSessionRuntime({
    sessions,threads:thread,defaultModel:()=>models.existingModelId(settings.get().defaultApiModelConfigId),
    resolve:()=>definition,requireText:models.requireText,requireAvailable:base.presets.requireAvailable,
    world:{...read,state:base.state,provide:call=>worldProvider({...call,languageName:params.language})},
    async bindText(id){
      return {id,contextWindow:100000,maxTokens:8400,reasoning:false,async request(q){
        requests.push(q);
        params.during(q);
        if(params.fail)throw Error('MODEL_FAILED');
        const ids=q.phase==='compaction'?undefined:steps.shift();
        const name=q.tools.find(tool=>tool.name==='read_materials')?.name;
        if(ids&&!name)throw Error('MISSING_MATERIALS_TOOL');
        return {message:{role:'assistant',timestamp:Date.now(),stopReason:ids?'toolUse':'stop',content:ids?
          [{type:'toolCall',name:name!,id:'t'+requests.length,arguments:{ids}}]:
          [{type:'text',text:q.phase==='compaction'?'学校':'done'}]}};
      }};
    },
  });
  onTestFinished(()=>runtime.close());
  return {...base,definition,requests,steps,params,runtime,worldProvider};
}
export const system=(q:Query)=>q.messages.filter(m=>m.role==='system').map(m=>m.content).join('\n');
export const accepted={accepted(){}};
