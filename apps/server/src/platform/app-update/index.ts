import {createHash,randomUUID} from 'node:crypto';
import {rm} from 'node:fs/promises';
import type {InstallRequest,UpdateBuild,UpdateView} from '@sillyrealms/contracts/app-update';
import {z} from 'zod';
import {fresh,type GitHub} from '../../infra/github/index.js';
import {compareVersions,updateTarget,updateVersion} from '@sillyrealms/contracts/app-update';
import {source} from './github.js';

export type UpdateHost={
  build:UpdateBuild;
  interrupted?:boolean;
  install?:(request:InstallRequest)=>Promise<void>;
};
type Options={
  github:GitHub;signal:AbortSignal;host:UpdateHost;schema:number;path:string;
  busy:()=>boolean;backup:()=>Promise<void>;
};
function reason(error:unknown):NonNullable<UpdateView['error']>{
  if((error as NodeJS.ErrnoException)?.code==='ENOSPC')return 'space';
  if(error instanceof Error&&error.message==='GITHUB_RATE_LIMIT')return 'rate';
  if(error instanceof Error)for(const code of ['busy','denied','changed','invalid','backup','install'] as const)
    if(error.message===code)return code;
  return 'network';
}

const cached=z.strictObject({
  format:z.literal(1),build:z.string(),checkedAt:z.int().nonnegative(),listed:z.boolean(),
  candidate:z.strictObject({id:z.string().regex(/^[1-9]\d*-[a-f0-9]{64}$/),version:z.string().regex(updateVersion),
    notes:z.string().max(32000),published:z.string().max(128),size:z.int().positive().max(1024**3),manual:z.boolean()}).optional(),
});

export function createUpdates(options:Options,remote=source(options.host.build,options.schema,options.github.request)){
  const {signal,host,path}=options;
  const {version,platform,publicKey}=host.build;
  const base={version,platform,installable:platform!=='web'&&!!publicKey&&!!host.install};
  const {github}=options,cache=github.files.app;
  const build=createHash('sha256').update(JSON.stringify([version,platform,host.build.versionCode,
    !!host.build.manual,publicKey,options.schema])).digest('hex');
  const previousCheck=base.installable?cached.safeParse(cache.read()).data:undefined;
  let checkedAt:number|undefined;
  let state:UpdateView={...base,phase:'idle'};
  if(previousCheck&&previousCheck.build===build&&previousCheck.checkedAt<=Date.now()){
    const {candidate,listed}=previousCheck;
    if(!candidate||listed&&compareVersions(candidate.version,version)>0&&
      candidate.manual===updateTarget(host.build,candidate.version).manual){
      state=candidate?{...base,phase:'available',candidate}:{...base,phase:listed?'current':'empty'};
      checkedAt=previousCheck.checkedAt;
    }
  }
  function view():UpdateView{
    const retryAt=base.installable&&github.retryAt();
    return {...state,...checkedAt!==undefined&&{checkedAt},...retryAt&&{retryAt}};
  }
  function invalidate(code:string){
    if(code!=='changed'&&code!=='invalid')return;
    checkedAt=undefined;
    cache.remove();
  }
  let checking:Promise<UpdateView>|undefined;
  let transfer:{controller:AbortController;done:Promise<void>}|undefined;
  let ready=false;
  let lastRequest:string|undefined;
  let interrupted=host.interrupted;
  if(interrupted&&checkedAt!==undefined&&fresh(checkedAt)){
    state.error='install';
    interrupted=false;
  }
  function check(){
    if(!base.installable)return Promise.resolve(state);
    if(checking)return checking;
    if(transfer)throw Error('UPDATE_BUSY');
    const previous=state.candidate;
    const downloaded=state.phase==='downloaded';
    state={...base,phase:'checking',...previous&&{candidate:previous}};
    checking=remote.check(AbortSignal.any([signal,AbortSignal.timeout(8000)])).then(({candidate,listed})=>{
      state=candidate?{...base,phase:downloaded&&candidate.id===previous?.id?'downloaded':'available',candidate}:{...base,phase:listed?'current':'empty'};
      checkedAt=Date.now();
      cache.write({format:1,build,checkedAt,listed,candidate});
      if(interrupted){state={...state,error:'install'};interrupted=false;}
      return view();
    }).catch(error=>{
      const code=reason(error);
      invalidate(code);
      state={...base,phase:'failed',error:code,...previous&&code!=='changed'&&code!=='invalid'&&{candidate:previous}};
      return view();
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
      invalidate(code);
      state=controller.signal.aborted?{...base,phase:'available',candidate}:
        {...base,phase:'failed',error:code,...code!=='changed'&&code!=='invalid'&&{candidate}};
    }finally{transfer=undefined;}
  }
  return {
    installable:base.installable,
    locked:()=>state.phase==='preparing'||state.phase==='installing',
    ready(){
      if(ready)return;
      ready=true;
      if(checkedAt===undefined||!fresh(checkedAt))void check();
    },
    read:async(wait=false)=>wait&&checking?checking:view(),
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
