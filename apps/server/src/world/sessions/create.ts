import {randomUUID} from 'node:crypto';
import {z} from 'zod';
import type {WorldStore} from '../store/index.js';
import type {Sessions} from '../../platform/sessions/index.js';
import type {Threads} from '../../platform/threads/index.js';
import type {Preferences} from '../../platform/settings/index.js';
import {renderUserName} from '../content/prompt-template.js';
import {openingValues,runNamespace,runKey} from '../state/schema/run.js';
import {initial} from '../state/initial.js';

const id=z.string().min(1).refine(v=>v.trim()===v);
const request=z.strictObject({worldId:id,expectedRevision:z.int().positive(),userCharacterId:id,openingId:id,title:z.string().trim().min(1).nullable().optional(),
  runtimeConfig:z.strictObject({agentId:id.optional(),apiModelConfigId:id.nullable().optional(),
    thinkingLevel:z.enum(['off','minimal','low','medium','high','xhigh','max']).nullable().optional(),fontSize:z.int().optional()}).optional()});
export type Dependencies={
  sessions:Pick<Sessions,'create'|'get'|'update'|'remove'|'summaries'|'activityPage'>;
  threads:Pick<Threads,'create'|'seed'|'runData'>;
  defaults:()=>Pick<Preferences,'defaultAgentId'|'defaultApiModelConfigId'>;
  requireAvailable:(id:string)=>string;
  existingModelId:(id:string|null)=>string|null;
  worldChanged?:(sessionId:string)=>void;
  publish?:(name:string,data:Record<string,unknown>)=>unknown;
};
export function notify(d:Dependencies,name:string,data:Record<string,unknown>){
  const failed=()=>console.error({code:'WORLD_OBSERVER_FAILED',name});
  try{void Promise.resolve(d.publish?.(name,structuredClone(data))).catch(failed);}catch{failed();}
}
export function creation(store:WorldStore,d:Dependencies) {
  return (input:z.input<typeof request>)=>{
    const {worldId,expectedRevision,userCharacterId,openingId,title,runtimeConfig:options={}}=request.parse(input);
    const result=store.transaction(()=>{
      if(store.worlds.revision(worldId)!==expectedRevision)throw Error('WORLD_CONFLICT');
      const {data}=store.worlds.content(worldId);
      const user=data.characters.find(c=>c.id===userCharacterId&&c.userSelectable);
      if(!user) throw Error('INVALID_USER_CHARACTER');
      const opening=data.openings.find(o=>o.id===openingId);
      if(!opening||opening.userCharacterIds&&!opening.userCharacterIds.includes(userCharacterId))throw Error('INVALID_OPENING');
      const state=initial(data.state,'session');
      const prefs=d.defaults();
      const agentId=d.requireAvailable(options.agentId??prefs.defaultAgentId);
      const apiModelConfigId=d.existingModelId(options.apiModelConfigId===undefined?prefs.defaultApiModelConfigId:options.apiModelConfigId);
      const thinkingLevel=apiModelConfigId?options.thinkingLevel??null:null;
      const sessionId=randomUUID();
      const thread={sessionId,threadId:'main'};
      d.sessions.create({id:sessionId,title:title===undefined?opening.name:title,runtimeConfig:{
        agentId,apiModelConfigId,thinkingLevel,fontSize:options.fontSize??16}});
      store.saves.associate(sessionId,{worldId,userCharacterId,openingId},state);
      d.threads.create(thread);
      const content=renderUserName(opening.content,user.name);
      const position=d.threads.seed(thread,{agentId,content});
      const values=openingValues(data.state?.run,opening.state?.run);
      if(data.state?.run?.length)d.threads.runData(thread,position.runId,runNamespace).set(runKey,{values},0);
      return {sessionId,tipEntryId:position.entryId,timestamp:position.timestamp,opening:{threadId:thread.threadId,runId:position.runId,
        message:{id:position.entryId,timestamp:position.timestamp,role:'assistant',content,status:'complete'}}};
    },committed=>notify(d,'session.created',committed));
    return {sessionId:result.sessionId};
  };
}
