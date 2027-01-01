import {createHash,randomUUID} from 'node:crypto';
import {lstatSync,mkdirSync,readFileSync,readdirSync,renameSync,unlinkSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';

const maximum=256*1024;
const filename=(key:string)=>createHash('sha256').update(key).digest('hex')+'.json';
const missing=(error:unknown)=>(error as NodeJS.ErrnoException).code==='ENOENT';

// The workspace lock covers these small, bounded files. Keep the rename and
// installation identity check in the same turn, including during shutdown.
export function cache(root:string){
  function folder(nested:boolean){
    let path=root;
    for(const segment of nested?['.runtime','updates','plugins']:['.runtime','updates']){
      path=join(path,segment);
      mkdirSync(path,{recursive:true,mode:0o700});
      if(!lstatSync(path).isDirectory())throw Error('INVALID_CACHE_DIRECTORY');
    }
    return path;
  }
  function file(name:'app'|'rate'|'plugin',key?:string){
    const base=key===undefined?name+'.json':filename(key);
    const path=()=>join(folder(key!==undefined),base);
    function remove(){
      try{unlinkSync(path());}
      catch(error){if(!missing(error))console.error({code:'UPDATE_CACHE_REMOVE_FAILED'});}
    }
    function read():unknown{
      try{
        const src=path(),stat=lstatSync(src);
        if(!stat.isFile()||stat.size>maximum)return;
        return JSON.parse(readFileSync(src,'utf8'));
      }catch(error){
        if(!missing(error))console.error({code:'UPDATE_CACHE_READ_FAILED'});
      }
    }
    function write(value:unknown){
      let temporary:string|undefined;
      try{
        const target=path(),body=JSON.stringify(value);
        if(Buffer.byteLength(body)>maximum)throw Error('CACHE_TOO_LARGE');
        temporary=join(folder(key!==undefined),'.pending-'+randomUUID());
        writeFileSync(temporary,body,{mode:0o600,flag:'wx'});
        renameSync(temporary,target);
      }catch{
        console.error({code:'UPDATE_CACHE_WRITE_FAILED'});
        if(temporary)try{unlinkSync(temporary);}catch{/* Clean up on restart. */}
      }
    }
    return {read,write,remove};
  }
  function prune(keys:string[]){
    const active=new Set(keys.map(filename));
    for(const nested of [false,true]){
      try{
        const dir=folder(nested);
        for(const entry of readdirSync(dir,{withFileTypes:true})){
          const name=entry.name;
          if(entry.isFile()&&(/^\.pending-[a-f0-9-]{36}$/.test(name)||
            nested&&/^[a-f0-9]{64}\.json$/.test(name)&&!active.has(name)))unlinkSync(join(dir,name));
        }
      }catch{console.error({code:'UPDATE_CACHE_CLEANUP_FAILED'});}
    }
  }
  return {app:file('app'),rate:file('rate'),plugin:(id:string)=>file('plugin',id),prune};
}
