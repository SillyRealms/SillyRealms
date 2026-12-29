import {z} from 'zod';
import type {ToolCandidate,ToolResult} from '../agent/capabilities.js';
import {bytesOf,decode,parseMain,mainItem,rootOf,limit,type BoundSkill,type Entry} from './discovery.js';
import {execute,type Schedule} from './executor.js';
import {catalog} from './catalog.js';

const readRequest=z.strictObject({paths:z.array(z.string().min(1)).min(1).max(16)});
const scriptRequest=z.strictObject({path:z.string().min(1),input:z.record(z.string(),z.json())});
type File={s:BoundSkill;entry:Entry};
const size=(data:unknown)=>Buffer.byteLength(JSON.stringify(data));
const compact=():ToolResult=>({text:'{"status":"too_large"}',data:{status:'too_large'}});
const reference=({s,entry}:File,run=false)=>({providerType:'plugin' as const,providerId:s.provider,
  refId:JSON.stringify([run?'skill-script':'skill',s.name,s.revision,entry.path])});
function media(path:string){
  const types:Record<string,string>={png:'image/png',jpg:'image/jpeg',jpeg:'image/jpeg',webp:'image/webp',gif:'image/gif',pdf:'application/pdf',wav:'audio/wav',mp3:'audio/mpeg'};
  return types[path.split('.').pop()!.toLowerCase()];
}
async function read(file:File,signal:AbortSignal,run:boolean,readable:boolean){
  const {s,entry}=file;
  const path=rootOf(s)+entry.path,revision=s.revision;
  if(s.signal.aborted)return {path,status:'unavailable'};
  const type=entry.kind==='asset'?media(entry.path):undefined;
  if(entry.bytes>limit&&!type)return {path,status:'too_large'};
  try{
    const bytes=await bytesOf(s,entry,signal,!!type);
    const binary={path,status:'ok',revision,mediaType:type??'application/octet-stream',bytes:entry.bytes};
    if(type)return binary;
    let content;
    try{content=decode(bytes);}
    catch{if(entry.kind==='asset')return binary;throw Error('INVALID_TEXT');}
    if(entry.kind==='asset'&&content.includes('\0'))return binary;
    if(entry.kind==='main')return mainItem(s,parseMain(s.name,content).content,run,readable);
    return {path,status:'ok',revision,content};
  }catch{
    signal.throwIfAborted();
    return {path,status:'unavailable'};
  }
}

export function composeSkills(skills:BoundSkill[],schedule:Schedule){
      const current=()=>skills.filter(s=>!s.signal.aborted&&!s.disableModelInvocation);
      const runnable=current().some(s=>s.entries.some(e=>e.kind==='script'));
  const files=new Map<string,File>();
  for(const s of current())for(const entry of s.entries)files.set(rootOf(s)+entry.path,{s,entry});
  const descriptions=catalog(current().map(s=>({name:s.name,description:s.description,location:rootOf(s)+'SKILL.md'})),
    []);
  const tools:ToolCandidate[]=[];
  if(current().length)tools.push({...descriptions.read,compact,
    async execute(args,signal){
      const {paths}=readRequest.parse(args);
      const items=[];
      let total=0;
      for(const path of paths){
        const file=files.get(path);
        const item=file?await read(file,signal,runnable,true):{path,status:'unavailable'};
        total+=size(item);
        if(total>limit)return compact();
        items.push(item);
      }
      return readResult(items,files);
    },
    beforeCommit(value){
      if(!value.data?.items)return value;
      return readResult(JSON.parse(value.text).items,files);
    }});
  if(runnable)tools.push({...descriptions.run,compact,
    async execute(args,signal){
      const {path,input}=scriptRequest.parse(args),file=files.get(path);
      if(!file||file.entry.kind!=='script')return unavailable(path);
      const {s,entry}=file;
      const result=await execute(schedule,s,entry,input,signal);
      if(s.signal.aborted||result.status==='unavailable')return unavailable(path);
      const info={path,status:result.status,revision:s.revision};
      return {text:JSON.stringify({...info,...result}),data:info,...result.status==='ok'&&{references:[reference(file,true)]}};
    },
    beforeCommit(value){
      const path=value.data?.path;
      return typeof path==='string'&&files.get(path)?.s.signal.aborted?unavailable(path):value;
    }});
  return tools;
}
function unavailable(path:string){
  const data={path,status:'unavailable'};
  return {data,text:JSON.stringify(data)};
}
function readResult(raw:{path:string;status:string;revision?:string}[],files:Map<string,File>):ToolResult{
  const references=[];
  const items=[];
  for(const item of raw){
    const file=files.get(item.path);
    if(!file||file.s.signal.aborted){items.push({path:item.path,status:'unavailable'});continue;}
    if(item.status==='ok')references.push(reference(file));
    items.push(item);
  }
  if(size({items})>limit)return compact();
  return {text:JSON.stringify({items}),references,data:{items:items.map(({path,status,revision})=>({path,status,...revision&&{revision}}))}};
}
