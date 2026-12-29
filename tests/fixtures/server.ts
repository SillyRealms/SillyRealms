import {builtinModels,createScratch,compose,listen} from '@sillyrealms/server/testing';
import type {Launch} from '@sillyrealms/server';
import {cp,readFile,writeFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {join} from 'node:path';
import {onTestFinished} from 'vitest';
import {Vault,standard,textConfig} from './model-credentials.js';
import {card,choice} from './world.js';

export async function launch(overrides:Partial<Launch>&{assetRoot?:string}={}){
  const temp=await createScratch();
  onTestFinished(()=>temp.dispose());
  const assetRoot=overrides.assetRoot??join(temp.root,'bootstrap'),dataRoot=join(temp.root,'data');
  if(!overrides.assetRoot){
    const built='apps/server/dist/bootstrap';
    const index=JSON.parse(await readFile(join(built,'index.json'),'utf8'));
    await cp(join(built,'builtin'),join(assetRoot,'builtin'),{recursive:true});
    const body=JSON.stringify({specVersion:standard.specVersion,id:'narrative-template',version:index.template.version,
      context:standard.context,instructions:standard.instructions,useWorld:standard.useWorld,plugins:standard.plugins});
    await writeFile(join(assetRoot,'builtin/templates',index.template.file),body);
    index.template.sha256=createHash('sha256').update(body).digest('hex');
    index.themes=index.themes.filter((theme:{defaultFor?:string})=>theme.defaultFor);
    await writeFile(join(assetRoot,'index.json'),JSON.stringify({...index,worlds:[],preinstalledPlugins:[]}));
  }
  return {dataRoot,assetRoot,credentials:new Vault(),webOrigin:'http://127.0.0.1:3601',stageOrigin:'http://127.0.0.1:3602',...overrides};
}
export function start(options:Launch&{assetRoot:string}){
  return compose(options,{assetRoot:options.assetRoot});
}
export async function service(url?:string,policy?:Launch['canAccessSession'],mediaFetch?:typeof fetch, overrides:Partial<Launch>&{assetRoot?:string}={}){
  const options=await launch({...overrides,...policy&&{canAccessSession:policy}});
  const registry=builtinModels();
  const provider=registry.getProvider(textConfig.providerId)!;
  const chat=registry.getModel(textConfig.providerId,textConfig.modelId)!;
  const local={...chat,contextWindow:100000,baseUrl:url??'http://127.0.0.1:1/v1'};
  registry.setProvider({...provider,baseUrl:local.baseUrl,getModels:()=>[local],getAllModels:()=>[local]});
  const running=await compose(options,{registry,assetRoot:options.assetRoot,...mediaFetch&&{mediaFetch}});
  const server=await listen(running);
  onTestFinished(server.close);
  const root=server.url+'/api/v1';
  const request=(path:string,method='GET',payload?:unknown,headers:Record<string,string>={},signal?:AbortSignal)=>
    fetch(root+path,{method,headers:{Origin:options.webOrigin,...payload!==undefined&&{'content-type':Buffer.isBuffer(payload)?
      'application/zip':'application/json'},...headers},...payload!==undefined&&{body:Buffer.isBuffer(payload)?payload:JSON.stringify(payload)},
      ...signal&&{signal}});
  async function call(path:string,method='GET',payload?:unknown,headers:Record<string,string>={}){
    const response=await request(path,method,payload,headers);
    const body=JSON.parse(await response.text());
    if(!body.success)throw Error(path+' '+body.errorCode);
    return body.data;
  }
  async function setup(){
    const {id}=await call('/api-model-configs','POST',textConfig);
    await call('/worlds/import','POST',card());
    const {sessionId}=await call('/world-sessions','POST',choice);
    const session='/sessions/'+sessionId;
    return {session,sessionId,modelConfigId:id,runs:session+'/threads/main/runs'};
  }
  return {server,options,root,request,call,setup,running};
}
export function platformStream(response:Response){
  return stream(response,(type,value)=>{
    if(type!=='session.event'||value.provider!==null||typeof value.event!=='string'||!value.data)
      throw Error('Expected a platform session event: '+JSON.stringify({type,value}));
    return {event:value.event,data:value.data as Record<string,unknown>};
  });
}
export function stream(response:Response,decode?:(type:string,value:Record<string,unknown>)=>{event:string;data:Record<string,unknown>}){
  const reader=response.body!.getReader();
  const decoder=new TextDecoder();
  let pending='';
  const events:{event:string;data:Record<string,unknown>}[]=[];
  async function until(name:string){
    for(;;){
      const index=pending.indexOf('\n\n');
      if(index<0){
        const next=await reader.read();
        if(next.done)throw Error('Expected '+name+' got '+JSON.stringify(events));
        pending+=decoder.decode(next.value,{stream:true});continue;
      }
      const [line,body]=pending.slice(0,index).split('\n');
      pending=pending.slice(index+2);
      if(!line?.startsWith('event: '))continue;
      const type=line.slice(7),value=JSON.parse(body!.slice(6));
      const {event,data}=decode?decode(type,value):{event:type,data:value};
      events.push({event,data});
      if(name===event)return data;
    }
  }
  return {events,until,cancel:()=>reader.cancel()};
}
export const sse={accept:'text/event-stream'};
