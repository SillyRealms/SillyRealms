import {randomUUID} from 'node:crypto';
import {rm} from 'node:fs/promises';
import type {InstallRequest,UpdateBuild,UpdateView} from '@sillyrealms/contracts/app-update';
import {source} from './github.js';

export type UpdateHost={
  build:UpdateBuild;
  interrupted?:boolean;
  install?:(request:InstallRequest)=>Promise<void>;
};
type Options={
  signal:AbortSignal;host:UpdateHost;schema:number;path:string;
  busy:()=>boolean;backup:()=>Promise<void>;
};
function reason(error:unknown):NonNullable<UpdateView['error']>{
  if((error as NodeJS.ErrnoException)?.code==='ENOSPC')return 'space';
  if(error instanceof Error)for(const code of ['busy','rate','changed','invalid','backup','install'] as const)
    if(error.message===code)return code;
  return 'network';
}

export function createUpdates(options:Options,remote=source(options.host.build,options.schema)){
  const {signal,host,path}=options;
  const {version,platform,publicKey}=host.build;
  const base={version,platform,installable:platform!=='web'&&!!publicKey&&!!host.install};
  let state:UpdateView={...base,phase:'idle'};
  let checking:Promise<UpdateView>|undefined;
  let transfer:{controller:AbortController;done:Promise<void>}|undefined;
  let ready=false;
  let lastRequest:string|undefined;
  let interrupted=host.interrupted;
  function check(){
    if(!base.installable)return Promise.resolve(state);
    if(checking)return checking;
    if(transfer)throw Error('UPDATE_BUSY');
    const previous=state.candidate;
    const downloaded=state.phase==='downloaded';
    state={...base,phase:'checking',...previous&&{candidate:previous}};
    checking=remote.check(AbortSignal.any([signal,AbortSignal.timeout(8000)])).then(({candidate,listed})=>{
      state=candidate?{...base,phase:downloaded&&candidate.id===previous?.id?'downloaded':'available',candidate}:{...base,phase:listed?'current':'empty'};
      if(interrupted){state={...state,error:'install'};interrupted=false;}
      return state;
    }).catch(error=>{
      const code=reason(error);
      state={...base,phase:'failed',error:code,...previous&&code!=='changed'&&code!=='invalid'&&{candidate:previous}};
      return state;
    }).finally(()=>{checking=undefined;});
    return checking;
  }
  async function execute(controller:AbortController,request:Pick<InstallRequest,'task'>,opening:boolean){
    const candidate=state.candidate!;
    const running=AbortSignal.any([controller.signal,signal,AbortSignal.timeout(15*60_000)]);
    try{
      if(!opening)await rm(path,{force:true});
      const proof=opening?await remote.revalidate(candidate,running):
        await remote.download(candidate,path,running,received=>{state={...state,received};});
      running.throwIfAborted();
      if(candidate.manual&&!opening){
        state={...base,phase:'downloaded',candidate};
        return;
      }
      if(options.busy())throw Error('busy');
      state={...state,phase:'preparing'};
      try{await options.backup();}catch(e){
        throw Error(reason(e)==='space'?'space':'backup',{cause:e});
      }
      running.throwIfAborted();
      state={...state,phase:'installing'};
      await host.install!({type:'install',...request,...proof}).catch(e=>{throw Error('install',{cause:e});});
      state={...base,phase:'available',candidate};
    }catch(error){
      await rm(path,{force:true}).catch(()=>{});
      const code=reason(error);
      state=controller.signal.aborted?{...base,phase:'available',candidate}:
        {...base,phase:'failed',error:code,...code!=='changed'&&code!=='invalid'&&{candidate}};
    }finally{transfer=undefined;}
  }
  return {
    installable:base.installable,
    locked:()=>state.phase==='preparing'||state.phase==='installing',
    ready(){if(!ready){ready=true;void check();}},
    read:async(wait=false)=>wait&&checking?checking:state,
    check,
    upgrade(id:string,requestId:string,opening=false){
      if(!base.installable||state.candidate?.id!==id)throw Error('UPDATE_CONFLICT');
      if(lastRequest===requestId)return state;
      if(checking||transfer)throw Error('UPDATE_BUSY');
      if(opening!==(state.phase==='downloaded')||opening&&!state.candidate.manual)throw Error('UPDATE_CONFLICT');
      if(options.busy())return state={...base,candidate:state.candidate,phase:'failed',error:'busy'};
      lastRequest=requestId;
      const task=randomUUID(),controller=new AbortController();
      state={...base,candidate:state.candidate,phase:opening?'preparing':'downloading',task,received:opening?state.candidate.size??0:0};
      transfer={controller,done:execute(controller,{task},opening)};
      return state;
    },
    async cancel(task:string){
      if(!transfer||task!==state.task||state.phase!=='downloading')throw Error('UPDATE_CONFLICT');
      transfer.controller.abort();
      await transfer.done;
      return state;
    },
    async close(){if(state.phase!=='installing')await transfer?.done;await checking;}
  };
}
