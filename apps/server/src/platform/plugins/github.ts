import {Readable} from 'node:stream';
import {z} from 'zod';
import {maxArchive} from './archive.js';
import {pluginId,parts} from './manifest.js';

const pathPattern=/^[a-z0-9][a-z0-9-]{0,38}\/[a-z0-9_.-]{1,100}$/i;
const numericId=z.string().regex(/^[1-9]\d*$/);
const binding=z.object({repository:z.string().regex(pathPattern),repositoryId:numericId});
// Origin describes installed bytes. Existing snapshots retain their actual commit.
export const origin=z.xor([
  binding.extend({commit:z.string().regex(/^[a-f0-9]{40}$/)}),
  binding.extend({releaseId:numericId,assetId:numericId,sha256:z.string().regex(/^[a-f0-9]{64}$/)}),
]);
export type Origin=z.infer<typeof origin>;
export function publicOrigin(github:Origin){
  const {repository}=github;
  if('commit' in github)return {repository,commit:github.commit};
  return {repository,releaseId:github.releaseId,assetId:github.assetId,sha256:github.sha256};
}
function validate(repo:string){
  if(!pathPattern.test(repo)||/\/\.+$/.test(repo))throw Error('GITHUB_INVALID_URL');
  return repo;
}
export function repository(url:string){
  return validate(/^https:\/\/github\.com\/([^/?#]+\/[^/?#]+)\/?$/i.exec(url)?.[1]?.replace(/\.git$/i,'')??'');
}
const info=z.object({id:z.int().positive(),full_name:z.string().regex(pathPattern),private:z.literal(false)});
const release=z.object({id:z.int().positive(),url:z.string(),draft:z.literal(false),prerelease:z.literal(false),tag_name:z.string()});
const details=z.object({body:z.string().nullish(),assets:z.array(z.looseObject({name:z.string()}))});
const asset=z.object({id:z.int().positive(),state:z.literal('uploaded'),size:z.int().positive(),
  digest:z.string().regex(/^sha256:[a-f0-9]{64}$/),browser_download_url:z.string()});

// Only the API repository name is case-insensitive. Never rewrite a manifest ID.
export function matchesRepository(id:string,repository:string){
  return id===repository.toLowerCase()&&pluginId.safeParse(id).success;
}

async function read(url:string,signal:AbortSignal,transport:typeof fetch){
  const timeout=AbortSignal.any([signal,AbortSignal.timeout(15_000)]);
  try{
    const response=await transport(url,{signal:timeout,redirect:'manual',credentials:'omit',
      headers:{accept:'application/vnd.github+json','user-agent':'SillyRealms'}});
    if(response.status!==200||!response.body){
      await response.body?.cancel();
      if(response.status>=300&&response.status<400)throw Error('GITHUB_REDIRECT');
      if(response.status===429)throw Error('GITHUB_RATE_LIMIT');
      if(response.status===403)throw Error('GITHUB_ACCESS_DENIED');
      if(response.status===404)throw Error(url.endsWith('/releases/latest')?'GITHUB_NO_RELEASE':'GITHUB_NOT_FOUND');
      throw Error('GITHUB_REQUEST_FAILED');
    }
    const chunks:Uint8Array[]=[];
    let bytes=0;
    for await(const chunk of response.body){
      bytes+=chunk.byteLength;
      if(bytes>1024*1024)throw Error('PLUGIN_SIZE_LIMIT');
      chunks.push(chunk);
    }
    return JSON.parse(new TextDecoder('utf8',{fatal:true}).decode(Buffer.concat(chunks))) as unknown;
  }catch(error){
    signal.throwIfAborted();
    if(error instanceof Error&&(error.message.startsWith('GITHUB_')||error.message==='PLUGIN_SIZE_LIMIT'))throw error;
    throw Error('GITHUB_REQUEST_FAILED',{cause:error});
  }
}
function versionInfo(base:string,raw:unknown){
  const rel=release.safeParse(raw);
  if(!rel.success)throw Error('GITHUB_NO_RELEASE');
  const {id,url,tag_name:tag}=rel.data;
  if(url.toLowerCase()!==(base+'/releases/'+id).toLowerCase())throw Error('PLUGIN_ORIGIN_CONFLICT');
  const version=tag.slice(1),advertised=parts(version);
  if(!tag.startsWith('v')||!advertised||advertised.pre)throw Error('GITHUB_INVALID_TAG');
  return {releaseId:String(id),version};
}

export async function latest(repo:string,signal:AbortSignal,transport:typeof fetch=fetch){
  const base='https://api.github.com/repos/'+validate(repo);
  return versionInfo(base,await read(base+'/releases/latest',signal,transport));
}

// Always re-read both endpoints at installation time, even with a fresh version hint.
export async function installationSource(repo:string,signal:AbortSignal,transport:typeof fetch=fetch,expected?:Origin){
  const base='https://api.github.com/repos/'+validate(repo);
  const stop=new AbortController();
  const active=AbortSignal.any([signal,stop.signal]);
  const [repositoryInfo,releaseInfo]=await Promise.all([
    read(base,active,transport),read(base+'/releases/latest',active,transport),
  ]).catch(error=>{stop.abort();throw error;});
  const meta=info.safeParse(repositoryInfo);
  if(!meta.success||meta.data.full_name.toLowerCase()!==repo.toLowerCase()||
    expected&&(String(meta.data.id)!==expected.repositoryId||expected.repository.toLowerCase()!==repo.toLowerCase()))
    throw Error('PLUGIN_ORIGIN_CONFLICT');
  const repository=meta.data.full_name,id=repository.toLowerCase();
  if(!pluginId.safeParse(id).success)throw Error('GITHUB_PLUGIN_ID_MISMATCH');
  const {releaseId,version}=versionInfo(base,releaseInfo);
  const name=id.replace('/','--')+'-'+version+'.zip';
  const result=details.safeParse(releaseInfo);
  if(!result.success)throw Error('GITHUB_INVALID_ASSET');
  const {assets,body}=result.data;
  const matches=assets.filter(item=>item.name===name);
  const item=asset.safeParse(matches[0]);
  if(matches.length!==1||!item.success)throw Error('GITHUB_INVALID_ASSET');
  const {size,digest,browser_download_url:url}=item.data;
  if(size>maxArchive)throw Error('PLUGIN_SIZE_LIMIT');
  if(url.replace(/%2b/ig,'+')!=='https://github.com/'+repository+'/releases/download/v'+version+'/'+name)
    throw Error('GITHUB_INVALID_ASSET');
  const github={repository,repositoryId:String(meta.data.id),releaseId,assetId:String(item.data.id),sha256:digest.slice(7)};
  const notes=body?body.slice(0,16384)+(body.length>16384?'…':''):undefined;
  return {github,id,version,size,url,notes,checkedAt:Date.now()};
}

export async function download(source:Awaited<ReturnType<typeof installationSource>>,signal:AbortSignal){
  const timeout=AbortSignal.any([signal,AbortSignal.timeout(60_000)]);
  let url=source.url;
  for(let redirects=0;redirects<=3;redirects++){
    const response=await fetch(url,{signal:timeout,redirect:'manual',credentials:'omit',
      headers:{accept:'application/octet-stream','user-agent':'SillyRealms'}}).catch(error=>{
      signal.throwIfAborted();
      throw Error('GITHUB_REQUEST_FAILED',{cause:error});
    });
    if(response.status===200&&response.body)return Readable.fromWeb(response.body,{signal:timeout});
    await response.body?.cancel();
    if(response.status===404)throw Error('GITHUB_NOT_FOUND');
    if(![301,302,303,307,308].includes(response.status))throw Error('GITHUB_REQUEST_FAILED');
    const location=response.headers.get('location');
    if(!location||!URL.canParse(location,url))throw Error('GITHUB_REDIRECT');
    const next=new URL(location,url);
    if(next.protocol!=='https:'||next.username||next.password||
      !['release-assets.githubusercontent.com','objects.githubusercontent.com'].includes(next.host))throw Error('GITHUB_REDIRECT');
    url=next.href;
  }
  throw Error('GITHUB_REDIRECT');
}
