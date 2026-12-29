// Copied into the built service directory. The resolver can only see the shipped runtime.
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {start} from '@sillyrealms/server';

const credentials=new Map();
const webOrigin='http://127.0.0.1:3601';
const options={webOrigin,stageOrigin:'http://127.0.0.1:3602',dataRoot:resolve('data'),credentials};
const requests=[];
globalThis.fetch=async (input,init)=>{
  requests.push(await new Request(input,init).json());
  const call=[
    {name:'read_skill',arguments:JSON.stringify({paths:['/skills/studio/shop/menu-pricing/SKILL.md']})},
    {name:'run_skill_script',arguments:JSON.stringify({path:'/skills/studio/shop/menu-pricing/scripts/quote.js',input:{item:'rice',count:2}})},
  ][requests.length-1];
  const delta=call?{tool_calls:[{index:0,id:'price'+requests.length,type:'function',function:call}]}:{content:'Confirmed'};
  const chunk=(delta,finish_reason)=>'data: '+JSON.stringify({id:'r',model:'offline',object:'chat.completion.chunk',created:1,
    choices:[{index:0,delta,finish_reason}]})+'\n\n';
  return new Response(chunk({role:'assistant'},null)+chunk(delta,call?'tool_calls':'stop')+'data: [DONE]\n\n',
    {headers:{'Content-Type':'text/event-stream'}});
};
let sessionId;
const agentId='plugin:studio/shop#story';
for(const first of [true,false]){
  const server=await start(options);
  async function api(path,data,method=data?'POST':'GET'){
    const response=await server.fetch(new Request(webOrigin+'/api/v1/'+path,{method,
      headers:{Origin:webOrigin,'content-type':Buffer.isBuffer(data)?'application/zip':'application/json'},
      body:Buffer.isBuffer(data)?data:JSON.stringify(data)}));
    const json=await response.json();
    assert.equal(json.success,true,path+' '+json.errorCode);
    return json.data;
  }
  try{
    if(first){
      const {installId}=await api('plugins/inspect',await readFile('demo.zip'));
      const {item}=await api('plugins/install',{installId});
      assert.equal(item.enabled,false);
      await api('plugins/studio/shop/enabled',{enabled:true},'PATCH');
      await api('api-model-configs',{name:'Offline',providerId:'groq',modelId:'llama-3.1-8b-instant',apiKey:'offline'});
      const worldId='sr-world-driving-lesson';
      const {revision:expectedRevision}=await api('worlds/'+worldId);
      ({sessionId}=await api('world-sessions',{worldId,expectedRevision,openingId:'harbor',userCharacterId:'brother'}));
    }
    const detail=await api('agent-definitions/items/'+encodeURIComponent(agentId));
    assert.equal(detail.revision,1);
    assert.equal(detail.source,'studio/shop');
    requests.length=0;
    const result=await api('agent/execute',{sessionId,agentId,threadId:'main',input:'Price two bowls'});
    assert.equal(result.text,'Confirmed');
    assert.equal(requests.length,3);
    assert.deepEqual(requests[0].tools.map(t=>t.function.name),['read_skill','run_skill_script']);
    assert.doesNotMatch(JSON.stringify(requests[0].messages),/scripts\/quote\.js/);
    assert.match(JSON.stringify(requests[1].messages),/scripts\/quote\.js/);
    const output=JSON.parse(requests[2].messages.filter(m=>m.role==='tool').at(-1).content);
    assert.deepEqual(output.result,{ok:true,total:8});
    console.log(JSON.stringify({first,elapsedMs:performance.now(),peakRssKiB:process.resourceUsage().maxRSS}));
  }finally{await server.close();}
}
