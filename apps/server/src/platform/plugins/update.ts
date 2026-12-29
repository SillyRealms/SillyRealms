import {compareVersion} from './manifest.js';
import {latest,type Origin,type VerifiedManifest} from './github.js';

export type Install={github?:Origin|undefined;verified?:VerifiedManifest|undefined;notes?:string|undefined};
type Target={id:string;version:string;install:Install;removed?:AbortSignal};
type Result={verified:VerifiedManifest;notes?:string|undefined};
const concurrency=2;
export async function checkUpdates(rows:Target[],signal:AbortSignal,save:(target:Target,result:Result)=>Promise<void>){
  const batch=new AbortController();
  const running=AbortSignal.any([signal,batch.signal]);
  let next=0;
  async function worker(){
    while(!running.aborted&&next<rows.length){
      const target=rows[next++]!;
      const github=target.install.github;
      if(!github||target.removed?.aborted)continue;
      const active=target.removed?AbortSignal.any([running,target.removed]):running;
      let result:Result;
      try{
        const {update,manifest}=await latest(github.repository,active,{id:target.id,github});
        if(!manifest||github.commit===update.commit||compareVersion(manifest.version,target.version)<=0)continue;
        result={verified:{commit:update.commit,manifest},notes:update.notes};
      }catch(error){
        if(active.aborted)continue;
        if(error instanceof Error&&error.message==='GITHUB_RATE_LIMIT')batch.abort();
        continue;
      }
      if(!signal.aborted&&!target.removed?.aborted)await save(target,result);
    }
  }
  const workers=Array.from({length:Math.min(concurrency,rows.length)},worker);
  try{await Promise.all(workers);}
  finally{batch.abort();await Promise.allSettled(workers);}
  signal.throwIfAborted();
}
