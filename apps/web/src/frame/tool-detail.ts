import type {ToolDetail,ToolDetailQuery} from '@sillyrealms/contracts/session-events';
import type {Invoke} from '@sillyrealms/contracts/frame';

type Target=ToolDetailQuery & {threadId:string;runId:string};
type Cached={runId:string;detail:ToolDetail;size:number};

// One reader session. Bound both the number of entries and retained text.
export function toolDetails(invoke:Invoke<AbortSignal>){
  const cache=new Map<string,Cached>();
  const pending=new Map<string,{runId:string;controller:AbortController;promise:Promise<ToolDetail>}>();
  const limit=2*1024*1024;
  let total=0;
  function drop(key:string){
    total-=cache.get(key)!.size;
    cache.delete(key);
  }
  function clear(runId?:string){
    for(const [key,item] of cache)if(!runId||item.runId===runId)drop(key);
    for(const [key,item] of pending)if(!runId||item.runId===runId){
      pending.delete(key);
      item.controller.abort();
    }
  }
  function load(target:Target,signal:AbortSignal){
    const {threadId,runId,resultEntryId,assistantEntryId,toolCallId}=target;
    const key=JSON.stringify([threadId,runId,resultEntryId,assistantEntryId,toolCallId]);
    const hit=cache.get(key);
    if(hit){
      cache.delete(key);cache.set(key,hit);
      return Promise.resolve(hit.detail);
    }
    const active=pending.get(key);
    if(active)return active.promise;
    const controller=new AbortController();
    const cancel=()=>{pending.delete(key);controller.abort();};
    signal.addEventListener('abort',cancel,{once:true});
    const promise=invoke<ToolDetail>('platform','runs.toolDetail',target,{signal:controller.signal})
      .then(detail=>{
        controller.signal.throwIfAborted();
        const size=JSON.stringify(detail.arguments).length+JSON.stringify(detail.provider).length+
          detail.content.reduce((n,v)=>n+v.text.length,0);
        if(size<=limit){
          cache.set(key,{runId,detail,size});total+=size;
          while(cache.size>16||total>limit)drop(cache.keys().next().value!);
        }
        return detail;
      }).finally(()=>{
        signal.removeEventListener('abort',cancel);
        if(pending.get(key)?.controller===controller)pending.delete(key);
      });
    pending.set(key,{runId,controller,promise});
    return promise;
  }
  return {clear,load};
}
