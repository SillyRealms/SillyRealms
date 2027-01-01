import {ZipFile} from '@sillyrealms/server/testing';
import type {PluginManifest} from '@sillyrealms/contracts/plugin';
import {buffer} from 'node:stream/consumers';

export async function author(id:string,capabilities:Pick<NonNullable<PluginManifest['runtime']>,'variables'|'tools'|'dynamicContext'>|undefined,code:string,files:Record<string,string>={},agent?:object,ui?:object){
  const zip=new ZipFile(),body=buffer(zip.outputStream);
  const manifest={specVersion:"0.4",id,version:'1.0.0',name:id.split('/')[1]!,
    ui,...code&&{runtime:{entry:'quickjs',path:'runtime/main.js',...capabilities}},
    ...agent&&{agents:[{id:'story',path:'agents/story.json',install:true}]}};
  if(agent)zip.addBuffer(Buffer.from(JSON.stringify(agent)),'agents/story.json');
  for(const [key,content] of Object.entries({'manifest.json':JSON.stringify(manifest),...code&&{'runtime/main.js':code},...files}))
    zip.addBuffer(Buffer.from(content),key);
  zip.end();return body;
}
export const tool=(name:string)=>({name,title:name,description:'test '+name});
export const memory=`({
  async dynamicContext(scope,ctx){
    let cursor;
    do {
      const page=await ctx.history.page({view:'effective',type:'context',provider:{providerType:'plugin',providerId:scope.providerId},limit:2,...(cursor?{cursor}:{})});
      if(page.items.some(item=>item.payload.key==='meal'))return [];
      cursor=page.cursor;
    } while(cursor);
    const row=await ctx.pluginData.get({scope:'notes',scopeId:ctx.sessionId,key:'meal'});
    return row?[{content:row.value,retention:'history',key:'meal',title:'Meal',dedup:true}]:[];
  },
  tools:{async search(_,scope,ctx){
    const row=await ctx.pluginData.get({scope:'notes',scopeId:ctx.sessionId,key:'meal'});
    return {text:row.value,references:[{refId:'meal'}]};
  }}
})`;
export const phone=`({
  variables(scope){return {contact:scope.target.threadId}},
  tools:{async message(_,scope,ctx){
    const key={scope:'inbox',scopeId:ctx.sessionId,key:scope.target.threadId};
    const row=await ctx.pluginData.set({...key,value:scope.input});
    return {text:'posted '+row.value};
  }}
})`;
export const status=`import {useEffect,useState} from 'react'
import {useSRAgentAPI,useSRSessionEvents,useSRRunAPI,useSRStateAPI} from '@sillyrealms/sdk'
export default function Update(){
 const events=useSRSessionEvents(),runs=useSRRunAPI(),agent=useSRAgentAPI(),state=useSRStateAPI()
 const [text,show]=useState('waiting')
 useEffect(()=>events.subscribe(['agent.finished'],async ({data})=>{
  if(data.mode!=='run'||data.status!=='completed'||data.threadId!=='main')return
  const key={runId:data.runId,key:'hp'}
  if(await runs.getData(key))return
  const result=await agent.execute({agentId:'narrative',input:'analyze'})
  if(result.text!=='Okay')return
  await state.update({scope:'session'},[{path:'hp',value:7}])
  await runs.setData({...key,value:7,version:0})
  show('hp '+(await runs.getData(key)).value)
 }),[events,agent,runs,state])
 return <output>{text}</output>
}`;
