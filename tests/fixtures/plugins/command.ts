import {pack} from './index.js';

const command=`
import {useState} from 'react';
import {useSRCommand,useSRAgentAPI,useSRSession} from '@sillyrealms/sdk';
export default function CommandProbe(){
  const [result,set]=useState('');
  const session=useSRSession(),agent=useSRAgentAPI();
  useSRCommand({id:'probe',title:'临时指令',async execute({signal,rawArgs}){
    const reply=await agent.execute({agentId:session.runtimeConfig.agentId,threadId:'main',input:'probe'},{signal});
    if(rawArgs==='fail')throw Error('临时指令失败');
    set(reply.text);
  }});
  return result?<output>结果 {result}</output>:null;
}`;

const hook=`({hooks:{async 'agentFinished'(param,ctx){
  if(ctx.execution.mode!=='run'||param.status!=='completed')return;
  await ctx.runData.set({key:'reply',value:param.text,version:0});
  await ctx.events.emit({event:'reply.ready',data:{}});
}}})`;

const reader=`
import {useEffect} from 'react';
import {useSRSession,useSRSessionEvents,useSRComposer,useSRRunAPI} from '@sillyrealms/sdk';
export default function Reply(){
  const {thread:{latestRunId,status}}=useSRSession();
  const events=useSRSessionEvents(),runs=useSRRunAPI(),{offerPrediction}=useSRComposer();
  useEffect(()=>{
    if(status!=='idle'||!latestRunId)return;
    let closed=false,withdraw;
    async function read(){
      const row=await runs.getData({runId:latestRunId,key:'reply'});
      if(!closed&&row&&!withdraw)withdraw=offerPrediction(row.value);
    }
    const off=events.subscribe({provider:{providerType:'plugin',providerId:'demo/probe'},events:['reply.ready']},read);
    read();
    return ()=>{closed=true;off();withdraw?.();};
  },[events,latestRunId,status,runs,offerPrediction]);
  return null;
}`;

export function commandPack({completed=false}={}){
  const components=[{id:'CommandProbe',path:'components/CommandProbe.tsx'}];
  const slots=[{id:'command',name:'临时指令',slot:'story.after',component:'CommandProbe'}];
  const files:Record<string,string>={'components/CommandProbe.tsx':command};
  if(completed){
    components.push({id:'Reply',path:'components/Reply.tsx'});
    slots.push({id:'reply',name:'完成通知',slot:'floating',component:'Reply'});
    files['components/Reply.tsx']=reader;
  }
  return pack({id:'demo/probe',name:'临时指令',specVersion:'0.4',version:'1.0.0',ui:{components,slots},
    ...completed&&{runtime:{entry:'quickjs',path:'runtime/main.js',hooks:['agentFinished']}}},completed?hook:'',files);
}
