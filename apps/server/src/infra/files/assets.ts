import {lstat,readFile} from 'node:fs/promises';
import {join} from 'node:path';
import {stageAsset,publishAsset,type AssetBody} from './staging.js';
import {parseSRAssetUri,validatePackagePath} from './package-path.js';
import {mediaType} from './media-type.js';
import {validateMedia} from './validate.js';

type Owner={providerType:'world'|'plugin';providerId:string};
type File={path:string;verify?:()=>void};
const prefix=(o:Owner)=>['uploads',o.providerType,Buffer.from(o.providerId).toString('base64url')];
function parts(path:string){
  try{return validatePackagePath(path,'assets').split('/');}catch{throw Error('INVALID_ASSET_PATH');}
}
export function assets(root:string,installed:(owner:Owner,relative:string)=>Promise<File>){
  async function upload(o:Owner,path:string){
    const names=[...prefix(o),...parts(path)];
    let current=root;
    for(const [i,name] of names.entries()){
      current=join(current,name);
      const stat=await lstat(current).catch(e=>{if(e.code!=='ENOENT')throw e;});
      if(!stat)return;
      if(i===names.length-1?!stat.isFile():!stat.isDirectory())throw Error('INVALID_ASSET_PATH');
    }
    return current;
  }
  async function open(o:Owner,path:string):Promise<File>{
    const found=await upload(o,path);
    if(found)return {path:found};
    try{return await installed(o,path);}
    catch(error){
      if((error as NodeJS.ErrnoException).code==='ENOENT')throw Error('ASSET_NOT_FOUND');
      throw error;
    }
  }
  async function read(o:Owner,uri:string,signal:AbortSignal,limit=10*1024*1024){
    const path=parseSRAssetUri(uri,'assets');
    const file=await open(o,path);
    if((await lstat(file.path)).size>limit)throw Error('INVALID_MEDIA');
    const bytes=await readFile(file.path,{signal});
    file.verify?.();
    return {bytes,mimeType:mediaType(path)};
  }
  async function write(o:Owner,path:string,body:AssetBody,signal:AbortSignal,check:()=>void){
    const destination=[...prefix(o),...parts(path)];
    return stageAsset(root,body,signal,async file=>{
      const mime=mediaType(path).split(';')[0]!;
      const bytes=await readFile(file,{signal});
      if(mime==='application/json'||mime==='text/plain'){
        const value=new TextDecoder('utf-8',{fatal:true}).decode(bytes);
        if(mime==='application/json')JSON.parse(value);
      }else validateMedia(bytes,mime);
      // Rename preserves the staged file's identity even if another writer replaces it immediately.
      const stat=await lstat(file);
      const created=await publishAsset(file,root,destination,()=>{signal.throwIfAborted();check();});
      return {stat,created};
    });
  }
  async function batch(o:Owner,path:string,files:{name:string;bytes:Uint8Array}[],signal:AbortSignal,check:()=>void){
    const destination=[...prefix(o),...parts(path)];
    for(const file of files)validateMedia(file.bytes,mediaType(file.name));
    await stageAsset(root,{files},signal,file=>publishAsset(file,root,destination,()=>{signal.throwIfAborted();check();}));
    return files.map(v=>'sr-asset://'+path+'/'+v.name);
  }
  return {open,upload,read,write,batch};
}
export type Assets=ReturnType<typeof assets>;
