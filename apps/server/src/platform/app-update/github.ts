import {createHash,createPublicKey,verify} from 'node:crypto';
import {open} from 'node:fs/promises';
import {z} from 'zod';
import type {UpdateBuild,UpdateCandidate} from '@sillyrealms/contracts/app-update';

const repo='SillyRealms/SillyRealms';
const releases='https://api.github.com/repos/'+repo+'/releases';
const asset=z.object({id:z.int().positive(),name:z.string(),size:z.int().nonnegative(),browser_download_url:z.string()});
const release=z.object({id:z.int().positive(),tag_name:z.string(),draft:z.boolean(),prerelease:z.boolean(),
  published_at:z.string().nullable(),body:z.string().nullish(),assets:z.array(asset)});
type Release=z.infer<typeof release>;
const version=/^(0|[1-9]\d{0,8})\.(0|[1-9]\d{0,8})\.(0|[1-9]\d{0,8})$/;
const target=z.object({platform:z.string(),name:z.string(),id:z.int().positive(),
  size:z.int().positive().max(1024**3),sha256:z.string().regex(/^[a-f0-9]{64}$/),versionCode:z.int().positive().optional()});
const signed=z.object({schema:z.literal(1),repository:z.literal(repo),channel:z.literal('stable'),
  appId:z.string(),releaseId:z.int(),tag:z.string(),version:z.string().regex(version),commit:z.string().regex(/^[a-f0-9]{40}$/),
  notesHash:z.string(),minVersion:z.string().regex(version),minSchema:z.int(),maxSchema:z.int(),targets:z.array(target)});
type Asset=z.infer<typeof asset>;
export type Package={manifest:string;signature:string;file:Asset;digest:string};
export type Selection={candidate?:UpdateCandidate;pkg?:Package;listed:boolean};
export type Transport=typeof fetch;
const hash=(value:string)=>createHash('sha256').update(value).digest('hex');
export function compare(a:string,b:string){
  // Installed beta builds can discover a stable release of the same version.
  // Remote tags and signed candidates still require a stable version.
  const split=(value:string)=>{
    const [core,beta]=value.split('-beta.');
    if(!core||!version.test(core)||beta!==undefined&&(!/^[1-9]\d{0,8}$/.test(beta)||value!==core+'-beta.'+beta))
      throw Error('invalid');
    return [...core.split('.').map(Number),beta===undefined?Number.MAX_SAFE_INTEGER:Number(beta)];
  };
  const parts=split(b);
  for(const [i,n] of split(a).entries()){
    const diff=n-parts[i]!;
    if(diff)return diff;
  }
  return 0;
}
function client(transport:Transport){
  let resumeAt=0;
  return async function request(url:string,signal:AbortSignal,download=false){
    if(Date.now()<resumeAt)throw Error('rate');
    for(let redirects=0;redirects<=3;redirects++){
      const res=await transport(url,{signal,redirect:'manual',headers:{'User-Agent':'SillyRealms-Update',
        Accept:download?'application/octet-stream':'application/vnd.github+json'}});
      if(res.status===200&&res.body)return res;
      await res.body?.cancel();
      if(res.status===429||res.status===403){
        const seconds=Number(res.headers.get('retry-after'));
        const reset=Number(res.headers.get('x-ratelimit-reset'))*1000;
        resumeAt=Math.min(Date.now()+3600_000,Math.max(Date.now()+1000*(seconds>0?seconds:60),reset||0));
        throw Error('rate');
      }
      if(res.status===404)throw Error('changed');
      if(!download||![301,302,303,307,308].includes(res.status))throw Error('network');
      const next=new URL(res.headers.get('location')??'',url);
      if(next.protocol!=='https:'||next.username||next.password||
        !['release-assets.githubusercontent.com','objects.githubusercontent.com'].includes(next.host))throw Error('invalid');
      url=next.href;
    }
    throw Error('invalid');
  };
}
async function bytes(res:Response,limit:number){
  let length=0;
  const chunks:Uint8Array[]=[];
  for await(const chunk of res.body!){
    length+=chunk.byteLength;
    if(length>limit)throw Error('invalid');
    chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString('utf8');
}
function file(row:Release,name:string){
  const matches=row.assets.filter(a=>a.name===name);
  const value=matches[0];
  if(matches.length!==1||!value||value.browser_download_url!=='https://github.com/'+repo+'/releases/download/'+row.tag_name+'/'+name)
    throw Error('invalid');
  return value;
}
function parse<T>(schema:z.ZodType<T>,raw:string){
  try{return schema.parse(JSON.parse(raw));}catch{throw Error('invalid');}
}
export function source(build:UpdateBuild,schema:number,transport:Transport=fetch){
  const request=client(transport);
  const android=build.platform==='android-arm64';
  const prefix=android?'android-v':build.platform==='web'?'web-v':'v';
  async function select(row:Release,signal:AbortSignal):Promise<Selection|undefined>{
    const v=row.tag_name.slice(prefix.length);
    if(!row.tag_name.startsWith(prefix)||!version.test(v)||row.draft||row.prerelease||!row.published_at||
      compare(v,build.version)<=0)throw Error('changed');
    const notes=row.body??'';
    const candidate={version:v,published:row.published_at,notes:notes.slice(0,32000),id:String(row.id)};
    if(build.platform==='web'||!build.publicKey)return {candidate,listed:true};
    async function read(name:string){
      const item=file(row,name);
      return bytes(await request(item.browser_download_url,signal,true),64000);
    }
    const manifest=await read('sr-update.json');
    const signature=await read('sr-update.sig');
    const key=createPublicKey({key:Buffer.from(build.publicKey,'base64'),type:'spki',format:'der'});
    if(!verify('sha256',Buffer.from(manifest),key,Buffer.from(signature,'base64')))throw Error('invalid');
    const data=parse(signed,manifest);
    if(data.tag!==row.tag_name||data.version!==v||data.releaseId!==row.id||data.notesHash!==hash(notes)||
      data.appId!==(android?'com.sillyrealms.next':'com.sillyrealms.next.desktop'))throw Error('invalid');
    const targets=data.targets.filter(t=>t.platform===build.platform);
    if(!targets.length||compare(build.version,data.minVersion)<0||schema<data.minSchema||schema>data.maxSchema)return;
    const t=targets[0]!;
    const ext=android?'apk':build.platform==='win-x64'?'exe':'zip';
    if(targets.length!==1||t.name!=='SillyRealms-'+v+'-'+build.platform+'.'+ext||
      (android&&(!t.versionCode||!build.versionCode||t.versionCode<=build.versionCode)))throw Error('invalid');
    const item=file(row,t.name);
    if(t.id!==item.id||t.size!==item.size)throw Error('invalid');
    return {listed:true,candidate:{...candidate,id:row.id+'-'+hash(manifest),size:t.size},
      pkg:{manifest,signature,file:item,digest:t.sha256}};
  }
  async function check(signal:AbortSignal):Promise<Selection>{
    const list:Release[]=[];
    for(let page=1;;page++){
      if(page>20)throw Error('network');
      const res=await request(releases+'?per_page=100&page='+page,signal);
      const rows=parse(z.array(release),await bytes(res,8*1024**2));
      list.push(...rows.filter(row=>!row.draft&&!row.prerelease&&row.published_at&&row.tag_name.startsWith(prefix)
        &&version.test(row.tag_name.slice(prefix.length))));
      if(!res.headers.get('link')?.includes('rel="next"'))break;
    }
    const tag=(row:Release)=>row.tag_name.slice(prefix.length);
    for(const row of list.sort((a,b)=>compare(tag(b),tag(a)))){
      if(compare(tag(row),build.version)<=0)break;
      const selection=await select(row,signal);
      if(selection)return selection;
    }
    return {listed:list.length>0};
  }
  async function download(candidate:UpdateCandidate,path:string,signal:AbortSignal,progress:(total:number)=>void){
    const id=candidate.id.split('-')[0];
    const row=parse(release,await bytes(await request(releases+'/'+id,signal),1024**2));
    const result=await select(row,signal);
    if(!result?.pkg||result.candidate?.id!==candidate.id)throw Error('changed');
    const {file,digest,manifest,signature}=result.pkg;
    const res=await request(file.browser_download_url,signal,true);
    const sha=createHash('sha256');
    const out=await open(path,'wx',0o600);
    let received=0;
    try{
      for await(const chunk of res.body!){
        signal.throwIfAborted();
        received+=chunk.byteLength;
        if(received>file.size)throw Error('invalid');
        sha.update(chunk);
        await out.writeFile(chunk);
        progress(received);
      }
      if(received!==file.size||sha.digest('hex')!==digest)throw Error('invalid');
      await out.sync();
    }finally{await out.close();}
    // The publisher may have withdrawn or replaced this release during a long download.
    const latest=parse(release,await bytes(await request(releases+'/'+id,signal),1024**2));
    if(latest.draft||latest.prerelease||latest.id!==row.id||latest.tag_name!==row.tag_name||latest.body!==row.body||
      [file.name,'sr-update.json','sr-update.sig'].some(name=>
        latest.assets.find(a=>a.name===name)?.id!==row.assets.find(a=>a.name===name)?.id))throw Error('changed');
    return {manifest,signature};
  }
  return {check,download};
}
