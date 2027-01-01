import type {WriteLease} from '../threads/index.js';
import type {RunRecorder,Receipt} from '../agent/history.js';
import type {Meta,RunOutcome} from '../agent/index.js';
import {snapshot} from './hooks.js';
import type {Services} from './invoke.js';

export function publish(s:Services,name:string,data:Record<string,unknown>) {
  try {s.publish?.(name,snapshot(data));} catch {console.error({code:'OBSERVER_FAILED',name});}
}

// Only the formal execution owns a recorder. Progress follows successful writes.
export function recording(s:Services,meta:Meta<'run'>,input:string,lease:WriteLease,
  model:{id:string;provider?:string}){
  const {executionId:runId,target:thread,agentId}=meta;
  const event=(name:string,detail:Record<string,unknown>={})=>publish(s,name,
    {...thread,runId,provider:model.provider??null,model:model.id,timestamp:Date.now(),...detail});
  const saved=new Set<string>();
  let userTimestamp=0;
  const original=lease.record;
  const record:RunRecorder={
    ...original,
    accept(admission){
      userTimestamp=admission.input.timestamp;
      return original.accept(admission);
    },
    assistant(snapshot){
      const position=original.assistant(snapshot);
      saved.add(position.entryId);
      return position;
    },
    settle:outcome=>s.sessions.transaction(()=>{
      const result=original.settle(outcome);
      s.sessions.touch(thread.sessionId);
      return result;
    }),
  };
  return {record,event,
    created(receipt:Receipt){
      saved.add(receipt.userEntryId);
      event('run.created',{agentId,tipEntryId:receipt.tipEntryId,messages:[{id:receipt.userEntryId,role:'user',status:'complete',
        content:input,timestamp:userTimestamp}]});
    },
    settled({status,throughEntryId,stopReason}:RunOutcome){
      event('run.settled',{tipEntryId:throughEntryId,savedMessageIds:[...saved],status,stopReason});
    },
  };
}
