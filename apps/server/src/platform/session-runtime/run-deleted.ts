import {setImmediate} from 'node:timers/promises';
import type {RunDeletedInput} from '@sillyrealms/contracts/hooks';
import type {DeletedHook,WorldAccess} from './extension.js';
import {backgroundTasks} from './background-tasks.js';

export function deletionTasks(){
  const background=backgroundTasks();
  function dispatch(id:string,owner:AbortSignal,hook:DeletedHook,input:RunDeletedInput,access?:WorldAccess){
    const name='runDeleted';
    const scheduled=background.schedule(owner,async parent=>{
      const lifetime=new AbortController();
      const timer=setTimeout(()=>lifetime.abort(),10_000);
      const signal=AbortSignal.any([parent,lifetime.signal]);
      try{
        await setImmediate();
        signal.throwIfAborted();
        await hook(input,signal,access);
      }catch{
        if(!parent.aborted)console.error({code:lifetime.signal.aborted?'HOOK_TIMEOUT':'HOOK_FAILED',id,name});
      }finally{
        clearTimeout(timer);
        lifetime.abort();
      }
    });
    if(!scheduled)console.error({code:'HOOK_UNAVAILABLE',id,name});
  }
  return {...background,dispatch};
}
