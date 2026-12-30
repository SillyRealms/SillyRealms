import {useRef,useLayoutEffect} from 'react';
import {useRuntime,useOwner} from './runtime.js';
import type {SessionCommand} from './types.js';

export function useSRCommand(command:SessionCommand){
  const runtime=useRuntime(),owner=useOwner();
  const current=useRef(command);
  useLayoutEffect(()=>{current.current=command;});
  const signature=JSON.stringify(command);
  useLayoutEffect(()=>{
    if(!runtime.session())throw Error('SESSION_REQUIRED');
    return runtime.register(owner,current.current,async(rawArgs,signal)=>{
      await current.current.execute({rawArgs,signal});
    });
  },[signature,runtime,owner]);
}
