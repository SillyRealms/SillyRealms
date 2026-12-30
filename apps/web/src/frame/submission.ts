import type {Recovery} from '@sillyrealms/contracts/frame';
import type {RunView} from '@sillyrealms/contracts/session-events';
import type {Runtime} from '@sillyrealms/sdk/runtime';

type Pending=Recovery & {uncertain:boolean};
type Snapshot={busy:boolean;waiting:boolean;recoveries:Pending[]};
type Stage=Pick<Runtime,'invoke'|'read'|'edit'|'draft'|'report'>;
const uncertain=(e:unknown)=>e instanceof Error&&(e.name==='AbortError'||('uncertain' in e&&e.uncertain));

// Owned by the frame, so removing the old turn cannot cancel its replacement.
export function submission(r:Stage,initial:Recovery[],changed:()=>void,progress:(event:string,data:unknown)=>void,
  wasDeleted:(id:string)=>boolean=()=>false){
  let state:Snapshot={busy:false,waiting:false,recoveries:initial.map(v=>({...v,uncertain:true}))};
  function update(patch:Partial<Snapshot>){
    state={...state,...patch};
    changed();
  }
  function remember(item:Recovery,unknown:boolean){
    update({recoveries:[...state.recoveries,{...item,uncertain:unknown}]});
  }
  async function clear(item:Recovery,revision?:number){
    try{
      await r.invoke('platform','recovery.clear',{id:item.id,...revision!==undefined&&{revision}});
      update({recoveries:state.recoveries.filter(v=>v.id!==item.id)});
    }catch{
      r.report(Error('stage:turn.clearFailed'));
    }
  }
  function restore(item:Recovery){
    if(r.draft().text)return false;
    r.edit(item.text.startsWith('/')?'/'+item.text:item.text);
    void clear(item,r.draft().revision);
    return true;
  }
  async function exclusive(work:()=>Promise<void>){
    if(state.busy)return;
    update({busy:true});
    try{await work();}catch(e){r.report(e);}
    finally{update({busy:false,waiting:false});}
  }
  async function run(input:string,onAccepted:()=>void,threadId?:string){
    const view=r.read().view;
    if(!view?.effectiveAgentId)throw Error('AGENT_REQUIRED');
    await r.invoke('platform','agent.run',{input,agentId:view.effectiveAgentId,threadId:threadId??view.threadId},{progress(event,data){
      if(event==='accepted')onAccepted();
      else if(event==='run.delta'||event==='run.tool'||event==='run.usage')progress(event,data);
    }});
  }
  const current=(turn:RunView)=>turn.finishedAt!==null&&r.read().status==='idle'&&r.read().latestRunId===turn.id;
  const remove=(turn:RunView)=>r.invoke('platform','runs.deleteTail',{threadId:turn.threadId,runId:turn.id});
  function deleteTurn(turn:RunView){
    if(!current(turn)||!turn.messages.some(m=>m.role==='user'))return;
    return exclusive(async()=>{
      try{await remove(turn);}
      catch(error){
        if(wasDeleted(turn.id))return;
        if(uncertain(error))throw Error('stage:turn.deleteUnknown');
        switch(error instanceof Error&&error.message){
          case 'RUN_CONFLICT':case 'THREAD_EMPTY':case 'OPENING_REQUIRED':throw Error('stage:turn.deleteConflict');
          case 'THREAD_BUSY':throw Error('stage:turn.deleteBusy');
          case 'UPDATE_BUSY':throw Error('stage:turn.deleteUpdate');
          default:throw Error('stage:turn.removeFailed');
        }
      }
    });
  }
  function regenerate(turn:RunView){
    const input=turn.messages.find(m=>m.role==='user')?.content;
    if(!input||!current(turn)||!r.read().view?.effectiveAgentId)return;
    return exclusive(async()=>{
      const item={id:crypto.randomUUID(),text:input};
      try{await r.invoke('platform','recovery.save',item);}
      catch{throw Error('stage:turn.backupFailed');}
      if(!current(turn))return clear(item);
      let deleted=false,accepted=false;
      try{
        await remove(turn);
        deleted=true;
        update({waiting:true});
        await run(input,()=>{
          accepted=true;
          update({waiting:false});
          void clear(item);
        },turn.threadId);
      }catch(e){
        if(accepted)throw e;
        if(uncertain(e)){
          remember(item,true);
          return;
        }
        if(!deleted){
          await clear(item);
          throw Error('stage:turn.deleteFailed');
        }
        if(!restore(item))remember(item,false);
        throw e;
      }
    });
  }
  return {read:()=>state,exclusive,run,deleteTurn,regenerate,restore,clear};
}
