import {cp,lstat,mkdir,mkdtemp,rename,rm,readFile,writeFile} from 'node:fs/promises';
import {basename,dirname,join} from 'node:path';
import type {InstallFailure,InstallRequest,UpdateBuild} from '@sillyrealms/contracts/app-update';

// Manual installers acknowledge opening. Automatic replacement shuts the process down.
export function installChannel(send:(request:InstallRequest)=>void){
  let pending:{task:string;resolve:()=>void;reject:(reason:Error)=>void}|undefined;
  return {
    install:(request:InstallRequest)=>new Promise<void>((resolve,reject)=>{
      if(pending)throw Error('UPDATE_BUSY');
      pending={task:request.task,resolve,reject};
      try{send(request);}catch(error){pending=undefined;reject(error);}
    }),
    opened(task:string){
      if(pending?.task===task){pending.resolve();pending=undefined;}
    },
    failed(message:InstallFailure){
      if(pending?.task===message.task){pending.reject(Error('UPDATE_FAILED'));pending=undefined;}
    }
  };
}

// Persist the expected version only for the interval where the OS may replace the process.
export async function trackReplacement(root:string,build:UpdateBuild,install:(request:InstallRequest)=>Promise<void>){
  const marker=join(dirname(root),'sr-update-pending.json');
  let interrupted=false;
  try{
    const pending=JSON.parse(await readFile(marker,'utf8'));
    interrupted=pending.platform!==build.platform||pending.version!==build.version;
    await rm(marker,{force:true});
  }catch(error){if((error as NodeJS.ErrnoException).code!=='ENOENT')interrupted=true;}
  await rm(join(dirname(root),build.platform==='android-arm64'?'sr-update.apk':'sr-update.bin'),{force:true}).catch(()=>{});
  return {build,interrupted,async install(request:InstallRequest){
    const {version}=JSON.parse(request.manifest);
    await writeFile(marker,JSON.stringify({platform:build.platform,version}),{mode:0o600,flag:'wx'});
    try{return await install(request);}
    finally{await rm(marker,{force:true});}
  }};
}

// Called under the application's exclusive data lock with new mutations suspended.
export async function snapshot(root:string,backup:(path:string)=>Promise<number>){
  const directory=join(dirname(root),'upgrade-backups');
  await mkdir(directory,{mode:0o700,recursive:true});
  const draft=await mkdtemp(join(directory,'.pending-'));
  try{
    await cp(root,draft,{recursive:true,filter:async src=>{
      if(src===join(root,'.runtime','updates'))return false;
      if(dirname(src)===root&&/^(?:\.sr-v3\.pid|(?:application|trace)\.sqlite(?:-.*)?)$/.test(basename(src)))return false;
      if((await lstat(src)).isSymbolicLink())throw Error('UNSAFE_BACKUP_PATH');
      return true;
    }});
    await backup(join(draft,'application.sqlite'));
    await rename(draft,join(directory,Date.now()+'-'+basename(draft).slice(-6)));
  }catch(error){await rm(draft,{recursive:true,force:true});throw error;}
}
