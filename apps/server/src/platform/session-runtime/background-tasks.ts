// The registration signal identifies one instance, including while it is retiring.
export function backgroundTasks(){
  const shutdown=new AbortController();
  const pending=new Map<AbortSignal,Set<Promise<void>>>();
  function schedule(owner:AbortSignal,start:(signal:AbortSignal)=>Promise<void>){
    const jobs=pending.get(owner)??new Set<Promise<void>>();
    if(shutdown.signal.aborted||owner.aborted||jobs.size>=16)return false;
    const signal=AbortSignal.any([owner,shutdown.signal]);
    const task=start(signal).finally(()=>{
      jobs.delete(task);
      if(!jobs.size)pending.delete(owner);
    });
    jobs.add(task);
    pending.set(owner,jobs);
    return true;
  }
  async function drain(signal:AbortSignal){
    await Promise.allSettled(pending.get(signal)??[]);
  }
  return {schedule,signal:shutdown.signal,drain,busy:()=>pending.size>0,hasPending:(signal:AbortSignal)=>pending.has(signal),async close(){
    shutdown.abort();
    await Promise.all([...pending.keys()].map(drain));
  }};
}
