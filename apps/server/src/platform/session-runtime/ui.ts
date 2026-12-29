import {z} from 'zod';
import {sameProvider} from '@sillyrealms/contracts/plugin';
import type {Target} from '@sillyrealms/contracts/session';
import {path,component,uiSchema,identity,type ComponentRequest,type DirectoryReply,type DirectoryItem} from '@sillyrealms/contracts/stage';
import {snapshot,type Registry} from './hooks.js';
import type {Services} from './invoke.js';

export async function collectUI(reg:Registry,target:Pick<Target,'sessionId'>,signal:AbortSignal,s:Services):Promise<DirectoryReply>{
  signal.throwIfAborted();
  const uiErrors:DirectoryReply['uiErrors']=[];
  const ui:DirectoryItem[]=[];
  const world=s.world,worldId=world?.binding(target.sessionId)?.worldId;
  if(world&&worldId){
    const ref={providerType:'world' as const,providerId:worldId};
    try{
      const item=await world.directory(worldId,()=>uiErrors.push({...ref,kind:'style',code:'STAGE_STYLE_FAILED'}));
      if(item)ui.push(uiSchema.parse(item));
    }catch{uiErrors.push({...ref,kind:'source',code:'UI_SOURCE_FAILED'});}
  }
  const sources=reg.sources().filter(r=>r.readUI&&r.snapshot?.().ui!==false);
  if(s.displayOrder)sources.sort((a,b)=>s.displayOrder!(a.id,b.id));
  const ids=new Set(sources.map(r=>r.id));
  for(const source of sources){
    signal.throwIfAborted();
    const ref={providerType:'plugin' as const,providerId:source.id};
    const lease=reg.acquire([source.id],target);
    try{
      if(lease.bound.get(source.id)?.source!==source)throw Error('STALE_COMPONENT');
      const result=await source.readUI!(target,signal);
      if(!result)continue;
      const item=uiSchema.parse(result.ui);
      if(!sameProvider(ref,item)||reg.lookup(source.id)?.source!==source)throw Error('STALE_COMPONENT');
      ui.push(item);
      if(result.styleFailed)uiErrors.push({...ref,kind:'style',code:'STAGE_STYLE_FAILED'});
    }catch{uiErrors.push({...ref,kind:'source',code:'UI_SOURCE_FAILED'});}
    finally{lease.release();}
  }
  for(const providerId of s.uiFailures?.(ids)??[])
    uiErrors.push({providerType:'plugin',providerId,kind:'source',code:'UI_SOURCE_FAILED'});
  signal.throwIfAborted();
  return snapshot({ui,uiErrors});
}
export async function components(reg:Registry,target:Pick<Target,'sessionId'>,request:ComponentRequest,signal:AbortSignal,s:Services){
  signal.throwIfAborted();
  const {providerType,providerId,version}=request;
  const requested=z.array(component).nonempty().parse(request.components);
  const ids=requested.map(row=>row.id);
  if(new Set(ids).size!==ids.length)throw Error('DUPLICATE_UI_ID');
  const lease=providerType==='plugin'?reg.acquire([providerId],target):undefined;
  const source=lease?.bound.get(providerId)?.source;
  const world=s.world;
  function verify(){
    signal.throwIfAborted();
    if(providerType==='world'){
      if(!world||world.binding(target.sessionId)?.worldId!==providerId||String(world.revision(providerId))!==version)
        throw Error('STALE_COMPONENT');
    }else if(!source?.components||reg.lookup(providerId)?.source!==source||source.resourceVersion?.(target)!==version||
      source.snapshot?.().ui===false)throw Error('STALE_COMPONENT');
  }
  try{
    verify();
    const rows=providerType==='world'?await world!.components(providerId,ids):await source!.components!(target,snapshot(requested),signal);
    verify();
    if(rows.length!==ids.length)throw Error('COMPONENT_MISSING');
    return requested.map(({id,path:entry})=>{
      const row=rows.find(row=>row.id===id&&row.path===entry);
      if(!row||!Object.hasOwn(row.files,entry))throw Error('COMPONENT_MISMATCH');
      return {id,path:entry,files:z.record(path,z.string()).parse(row.files),version,provider:identity(request)};
    });
  }finally{lease?.release();}
}
