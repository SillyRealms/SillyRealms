import {z} from 'zod';
import {isDeepStrictEqual} from 'node:util';
import {fresh,type GitHub} from '../../infra/github/index.js';
import {compareVersion,version,parts} from './manifest.js';
import {latest,origin,type Origin} from './github.js';

const record=z.strictObject({
  format:z.literal(1),id:z.string(),installed:version,origin,
  checkedAt:z.int().nonnegative(),releaseId:z.string().regex(/^[1-9]\d*$/),
  version:version.refine(value=>!parts(value)?.pre),
});
type Check=Pick<z.infer<typeof record>,'version'|'releaseId'|'checkedAt'>;
export type Install={github?:Origin|undefined;check?:Check};
type Target={id:string;version:string;install:Install};
type Outcome='current'|'newer'|'failed'|'skipped';

export function hint({install,version}:Target){
  const check=install.check;
  if(check&&compareVersion(check.version,version)>0)return {version:check.version,checkedAt:check.checkedAt};
}

const invalidRelease=new Set(['GITHUB_REDIRECT','GITHUB_NO_RELEASE','GITHUB_NOT_FOUND','PLUGIN_ORIGIN_CONFLICT',
  'GITHUB_INVALID_ASSET','GITHUB_INVALID_TAG','GITHUB_PLUGIN_ID_MISMATCH','PLUGIN_ID_MISMATCH','PLUGIN_RELEASE_CONFLICT',
  'PLUGIN_SIZE_LIMIT','INVALID_PLUGIN_PACKAGE','PLUGIN_SPEC_UNSUPPORTED','HOST_VERSION_UNSUPPORTED','PLUGIN_DIGEST_MISMATCH']);

export function updateChecks(github:GitHub,items:Map<string,Target>,notify:(id:string)=>void,closing:AbortSignal){
  const {files}=github;
  function restore(target:Target){
    const {id,install}=target;
    if(!install.github)return;
    const file=files.plugin(id),raw=file.read();
    if(raw===undefined)return;
    const row=record.safeParse(raw).data;
    if(row&&row.id===id&&row.installed===target.version&&row.checkedAt<=Date.now()&&
      isDeepStrictEqual(row.origin,install.github)){
      install.check={version:row.version,releaseId:row.releaseId,checkedAt:row.checkedAt};
    }else file.remove();
  }
  function save({id,version,install}:Target,check:Check){
    install.check=check;
    files.plugin(id).write({format:1,id,installed:version,origin:install.github,...check});
  }
  function invalidate(target:Target,error:unknown){
    if(items.get(target.id)?.install!==target.install||!(error instanceof Error)||!invalidRelease.has(error.message))return;
    // A failed preflight supersedes discovery that started against this installation.
    remove(target);
    delete target.install.check;
    notify(target.id);
  }

  // A manual request may extend an automatic batch with still-fresh targets.
  // Keep completed results until the whole batch settles so overlapping callers
  // never enqueue the same installation twice.
  type Job={target:Target;controller:AbortController;outcome:Outcome};
  const jobs=new Map<Install,Job>();
  const queue:Job[]=[];
  let running:Promise<void>|undefined;
  async function worker(){
    for(let job=queue.shift();job;job=queue.shift()){
      const {target,controller}=job;
      const {id,install}=target;
      if(closing.aborted||github.retryAt()||controller.signal.aborted||!install.github)continue;
      const signal=AbortSignal.any([closing,controller.signal]);
      try{
        const release=await latest(install.github.repository,signal,github.request);
        if(signal.aborted||items.get(id)?.install!==install)continue;
        save(target,{...release,checkedAt:Date.now()});
        job.outcome=hint(target)?'newer':'current';
        notify(id);
      }catch(error){
        if(signal.aborted)continue;
        if(error instanceof Error&&error.message==='GITHUB_RATE_LIMIT'){
          for(const other of jobs.values())other.controller.abort();
          continue;
        }
        invalidate(target,error);
        job.outcome='failed';
      }
    }
  }
  async function check(manual=true){
    const selected:Job[]=[];
    for(const target of items.values()){
      const {install}=target;
      if(!install.github||!manual&&install.check&&fresh(install.check.checkedAt))continue;
      let job=jobs.get(install);
      if(!job){
        job={target,controller:new AbortController(),outcome:'skipped'};
        jobs.set(install,job);
        queue.push(job);
      }
      selected.push(job);
    }
    if(!running&&queue.length){
      running=(async()=>{
        do{await Promise.all([worker(),worker()]);}while(queue.length);
        jobs.clear();
        running=undefined;
      })();
    }
    await running;
    const counts={total:selected.length,checked:0,newer:0,failed:0,skipped:0};
    for(const {outcome} of selected){
      if(outcome==='current'||outcome==='newer')counts.checked++;
      if(outcome!=='current')counts[outcome]++;
    }
    return {...counts,retryAt:github.retryAt()};
  }
  function remove(old:Target){
    const active=jobs.get(old.install);
    if(active){active.controller.abort();active.outcome='skipped';}
    files.plugin(old.id).remove();
  }
  function installed(target:Target,checkedAt?:number){
    const from=target.install.github;
    if(checkedAt!==undefined&&from&&'releaseId' in from)
      save(target,{version:target.version,releaseId:from.releaseId,checkedAt});
  }
  return {check,restore,installed,invalidate,remove,drain:()=>running};
}
