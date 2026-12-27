import {closeSync,fsyncSync,lstatSync,mkdirSync,openSync,readFileSync,readdirSync,renameSync,rmdirSync,unlinkSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {z} from 'zod';

const ids=z.array(z.string().min(1)).refine(a=>new Set(a).size===a.length);
const schema=z.strictObject({schemaVersion:z.literal(1),pending:z.strictObject({plugins:ids,worlds:ids})});
type Pending=z.infer<typeof schema>['pending'];
const stateFile='initialization.json',database='application.sqlite',staging='.sr-creating';
const stat=(path:string)=>lstatSync(path,{throwIfNoEntry:false});
function sync(directory:string){
  if(process.platform==='win32')return;
  const fd=openSync(directory,'r');
  try{fsyncSync(fd);}finally{closeSync(fd);}
}
function write(directory:string,pending:Pending){
  const target=join(directory,stateFile),tmp=target+'.tmp';
  if(stat(tmp)?.isFile())unlinkSync(tmp);
  writeFileSync(tmp,JSON.stringify({schemaVersion:1,pending})+'\n',{flag:'wx',mode:0o600,flush:true});
  renameSync(tmp,target);
  sync(directory);
}
function read(path:string){
  const entry=stat(path);
  if(!entry?.isFile()||entry.size>1024*1024)throw Error('INVALID_INITIALIZATION');
  return schema.parse(JSON.parse(readFileSync(path,'utf8'))).pending;
}

// Only called under the data-root lock. Publish the initial task list before
// opening the workspace to any service that can install or delete content.
export function prepareWorkspace(root:string,initial:Pending){
  return (create:(directory:string)=>void,verify:(path:string)=>void)=>{
    const stage=join(root,staging),target=join(root,database),record=join(root,stateFile);
    if(stat(target)&&!stat(stage))return;
    const foreign=()=>{throw Error('FOREIGN_DATA_ROOT');};
    if(readdirSync(root).some(n=>!['.sr-v3.pid',staging,database,stateFile].includes(n)))return foreign();
    if(stat(record)&&!stat(target))return foreign();
    if(!stat(stage))mkdirSync(stage,{mode:0o700});
    const info=stat(stage);
    if(!info?.isDirectory()||process.platform!=='win32'&&(info.mode&0o077)!==0)return foreign();
    const files=readdirSync(stage);
    if(files.some(f=>![stateFile,stateFile+'.tmp',database,database+'-journal'].includes(f)||!stat(join(stage,f))?.isFile()))return foreign();
    const snapshot=join(stage,stateFile),db=join(stage,database);
    if(files.includes(stateFile+'.tmp')&&files.length>1)return foreign();
    if(stat(db+'-journal')&&!stat(db))return foreign();
    if(stat(target)){
      verify(target);
      if(files.some(file=>file!==stateFile)||stat(snapshot)&&stat(record))return foreign();
    }else{
      if(!stat(snapshot)){
        if(files.some(f=>f!==stateFile+'.tmp'))return foreign();
        write(stage,initial);
        sync(root);
      }
      read(snapshot);
      // SQLite completes journal recovery before checking the staged schema.
      create(stage);
      verify(db);
      if(stat(db+'-journal')||stat(target))return foreign();
      renameSync(db,target);
      sync(root);
    }
    if(stat(snapshot)){
      read(snapshot);
      renameSync(snapshot,record);
      sync(root);
    }else read(record);
    rmdirSync(stage);
    sync(root);
  };
}

export function worklist(root:string){
  let pending:Pending;
  try{pending=read(join(root,stateFile));}
  catch{console.warn('INITIALIZATION_UNAVAILABLE: automatic preinstall disabled');pending={plugins:[],worlds:[]};}
  function finish(kind:keyof Pending,id:string){
    if(!pending[kind].includes(id))return;
    const next={...pending,[kind]:pending[kind].filter(key=>key!==id)};
    write(root,next);
    pending=next;
  }
  async function run(kind:keyof Pending,install:(id:string)=>Promise<void>){
    for(const id of pending[kind]){
      try{await install(id);}
      catch(error){
        const reason=error instanceof Error&&/^[A-Z_]+$/.test(error.message)?error.message:'INVALID_PACKAGE';
        console.error({code:kind==='plugins'?'PLUGIN_PREINSTALL_FAILED':'WORLD_PREINSTALL_FAILED',id,reason});
        continue;
      }
      // A failed receipt write must stop startup before user mutations are accepted.
      finish(kind,id);
    }
  }
  return {run,finish,hasPending:(kind:keyof Pending)=>pending[kind].length>0};
}
