import {sameProvider,type ProviderRef} from '@sillyrealms/contracts/plugin';
import type {Stats} from 'node:fs';
import {lstat} from 'node:fs/promises';
import type {Asset,assetGetRequest,assetReadRequest} from '@sillyrealms/contracts/assets';
import {worldNpmAsset} from '@sillyrealms/ui-compiler/allowed';
import {assetPath,type assetDirectory} from '../../infra/files/asset-directory.js';
import {mediaType} from '../../infra/files/media-type.js';
import type {Assets} from '../../infra/files/assets.js';

type Package=ReturnType<typeof assetDirectory>&{id:string;revision:string;version:string;uiVersion?:string};
type Owner={providerType:'world'|'plugin';providerId:string;sessionId:string};
type Query=ReturnType<typeof assetGetRequest.parse>;
type Lookup=ReturnType<typeof assetReadRequest.parse>;
export type Selection={provider:ProviderRef;version:string;revision:string;path:string;upload:boolean;stamp:string};
type Issue=(selection:Selection)=>string;
const stamp=(stat:Stats)=>[stat.dev,stat.ino,stat.size,stat.mtimeMs].join(':');
const own=(o:ProviderRef)=>({providerType:o.providerType,providerId:o.providerId});
const reserved=(path:string)=>path.toLowerCase()===worldNpmAsset;
function pathOf(uri:string){
  const path=assetPath(uri);
  if(reserved(path))throw Error('INVALID_ASSET_PATH');
  return path;
}
function conflict():never{throw Error('ASSET_REVISION_CONFLICT');}
function cursorStart(cursor:string|undefined,scope:string){
  if(!cursor)return 0;
  const value=JSON.parse(Buffer.from(cursor,'base64url').toString());
  if(!Array.isArray(value)||value.length!==2)throw Error('INVALID_CURSOR');
  const [key,index]=value;
  if(key!==scope)conflict();
  if(!Number.isSafeInteger(index)||index<0)throw Error('INVALID_CURSOR');
  return index;
}

export function assetService(files:Assets,world:(sid:string)=>Package|null,plugins:()=>Package[]){
  function target(caller:Owner,source:ProviderRef,expected?:string){
    const active=()=>source.providerType==='world'?world(caller.sessionId):plugins().find(p=>p.id===source.providerId);
    const pkg=active();
    if(!pkg)throw Error('ASSET_SOURCE_NOT_FOUND');
    if(pkg.id!==source.providerId||expected!==undefined&&expected!==(pkg.uiVersion??pkg.revision))conflict();
    const verify=()=>{
      const next=active();
      if(next?.id!==pkg.id||next.revision!==pkg.revision||next.uiVersion!==pkg.uiVersion)conflict();
    };
    return {pkg,source,verify};
  }
  function describe({pkg,source}:ReturnType<typeof target>,path:string,stat:Stats,upload:boolean,issue:Issue):Asset{
    if(!stat.isFile())throw Error('INVALID_ASSET_PATH');
    const url=issue({provider:source,version:pkg.uiVersion??pkg.revision,revision:pkg.revision,path,upload,stamp:stamp(stat)});
    return {uri:'sr-asset://'+path,...source,size:stat.size,mimeType:mediaType(path),url};
  }
  async function locate(caller:Owner,input:Lookup,selected?:Selection){
    const path=pathOf(input.uri),source=own(input);
    const current=target(caller,source,input.expectedVersion);
    const {pkg}=current;
    if(selected&&(selected.path!==path||!sameProvider(selected.provider,source)||selected.revision!==pkg.revision))conflict();
    const local=selected?selected.upload:sameProvider(source,caller);
    if(local&&!sameProvider(source,caller))throw Error('INVALID_BINDING');
    try{
      const uploaded=local?await files.upload(caller,path):undefined;
      if(selected?.upload&&!uploaded)conflict();
      const file=uploaded??(await pkg.locate(path)).path;
      const verify=(stat:Stats)=>{
        current.verify();
        if(selected&&stamp(stat)!==selected.stamp)conflict();
      };
      return {current,path,file,upload:!!uploaded,verify};
    }catch(e){
      current.verify();
      if(e instanceof Error&&(e.message==='ASSET_NOT_FOUND'||'code' in e&&e.code==='ENOENT'))return null;
      throw e;
    }
  }
  async function get(caller:Owner,input:Query,issue:Issue,signal:AbortSignal){
    if('uri' in input){
      const found=await locate(caller,input);
      if(!found)return null;
      const stat=await lstat(found.file);
      found.verify(stat);
      return describe(found.current,found.path,stat,found.upload,issue);
    }
    if(!('providerId' in input)){
      const w=world(caller.sessionId);
      return [...w?[{providerType:'world',providerId:w.id,version:w.uiVersion??w.revision}]:[],
        ...plugins().map(p=>({providerType:'plugin',providerId:p.id,version:p.uiVersion??p.revision}))];
    }
    const current=target(caller,own(input),input.expectedVersion),{pkg}=current;
    const scope=JSON.stringify([caller.sessionId,input.providerType,pkg.id,pkg.revision,pkg.uiVersion]);
    const start=cursorStart(input.cursor,scope),end=start+100;
    const entries=(await pkg.list(signal)).filter(e=>!reserved(e.path));
    current.verify();
    const items=entries.slice(start,end).map(({path,stat})=>describe(current,path,stat,false,issue));
    const nextCursor=end<entries.length?Buffer.from(JSON.stringify([scope,end])).toString('base64url'):null;
    return {items,nextCursor};
  }
  async function read(caller:Owner,input:Lookup,selected?:Selection){
    const found=await locate(caller,input,selected);
    if(!found)throw Error('ASSET_NOT_FOUND');
    return found;
  }
  async function write(caller:Owner,relative:string,body:ReadableStream<Uint8Array>,signal:AbortSignal,check:()=>void,issue:Issue){
    const current=target(caller,own(caller)),path=pathOf(relative);
    const {created,stat}=await files.write(caller,path,body,signal,()=>{check();current.verify();});
    current.verify();
    return {...describe(current,path,stat,true,issue),created};
  }
  return {get,read,write,display:files.open};
}
export type AssetService=ReturnType<typeof assetService>;
