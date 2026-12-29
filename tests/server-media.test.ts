import {test,expect} from 'vitest';
import {ZipFile} from '@sillyrealms/server/testing';
import {buffer} from 'node:stream/consumers';
import {card,choice} from './fixtures/world.js';
import {service,stream} from './fixtures/server.js';
import {installZip,pack} from './fixtures/plugins/index.js';
import {imageConfig} from './fixtures/model-credentials.js';
const plugin={providerType:'plugin' as const,providerId:'demo/test'};
const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+ip1sAAAAASUVORK5CYII=','base64');
test('bound image capability sends NovelAI character positions and authorized references without switching to img2img',async()=>{
  const calls:unknown[]=[];
  const mock:typeof fetch=async(url,init)=>{
    expect(String(url)).toBe('https://image.novelai.net/ai/generate-image');
    calls.push(JSON.parse(String(init?.body)));
    return Response.json({images:[{image:png.toString('base64'),index:0,seed:0}]},{status:201});
  };
  const {setup,call,request}=await service(undefined,undefined,mock);
  const {session}=await setup();
  await installZip(call,await pack());
  const version=(await call(session+'/ui')).ui.find((r:{providerId:string})=>r.providerId===plugin.providerId).version;
  const [item]=await call(session+'/ui/components','POST',{...plugin,version,
    components:[{id:'Demo',path:'components/Scene.tsx'}]});
  const headers={'X-SR-Binding':item.binding.token};
  const modelId='nai-diffusion-5-full';
  const {id}=await call('/api-model-configs','POST',{...imageConfig,providerId:'novelai',modelId});
  expect((await request('/assets/plugins/demo/test/assets/hero.png','POST',png,headers)).status).toBe(201);
  const centers=[{x:0.25,y:0.5}];
  const description={caption:{base_caption:'character'}};
  const input={
    modelConfigId:id,prompt:'snow ridge',references:[{role:'reference',assetPath:'sr-asset://assets/hero.png'}],
    options:{size:{width:1024,height:1536},seed:0,count:1,negativePrompt:'blurry',outputMimeType:'image/png'},
    providerOptions:{
      sampler:'k_euler',noise_schedule:'native',
      v4_prompt:{caption:{char_captions:[{char_caption:'hero',centers},
        {char_caption:'leopard',centers:[{x:0.75,y:0.5}]}]},use_coords:true,use_order:false},
      v4_negative_prompt:{caption:{char_captions:[{char_caption:'hat',centers}]},legacy_uc:false},
      director_reference_images:[0],director_reference_descriptions:[description],
      director_reference_information_extracted:[1],director_reference_strength_values:[1.5],
    },
  };
  const result=await call('/capabilities/image','POST',input,headers);
  expect(calls).toEqual([{model:modelId,input:'snow ridge',action:'generate',parameters:{
    width:1024,height:1536,n_samples:1,seed:0,negative_prompt:'blurry',image_format:'png',params_version:4,
    steps:28,scale:5,sampler:'k_euler',noise_schedule:'native',
    v4_prompt:{caption:{base_caption:'snow ridge',char_captions:[{char_caption:'hero',centers},
      {char_caption:'leopard',centers:[{x:0.75,y:0.5}]}]},use_coords:true,use_order:false},
    v4_negative_prompt:{caption:{base_caption:'blurry',char_captions:[{char_caption:'hat',centers}]},
      use_coords:false,use_order:true,legacy_uc:false},
    director_reference_images:[png.toString('base64')],director_reference_descriptions:[description],
    director_reference_information_extracted:[1],director_reference_strength_values:[1.5],
  }}]);
  const file=result.result.images[0].replace('sr-asset://','/assets/plugins/demo/test/');
  expect(Buffer.from(await (await request(file)).arrayBuffer())).toEqual(png);
  for(const bad of [
    {providerOptions:{director_reference_images:[1]}},
    {providerOptions:{n_samples:5}},
    {references:[{role:'reference',assetPath:'sr-asset://assets/missing.png'}]},
  ]) expect((await request('/capabilities/image','POST',{...input,...bad},headers)).ok).toBe(false);
  expect(calls).toHaveLength(1);
});
test('bound media with actual MOSI and MiniMax adapters, asset streaming and cache handling',async()=>{
  const mp3=Buffer.alloc(417);mp3.writeUInt32BE(0xfffb9000);
  const mock:typeof fetch=async url=>{
    if(String(url)==='https://api.mosi.cn/v1/images/generations')return Response.json({data:[{url:'https://cdn.mosi.cn/download'}]});
    if(String(url)==='https://cdn.mosi.cn/download')return new Response(png);
    if(String(url)==='https://api.minimax.cn/v1/t2a_v2')return Response.json({base_resp:{status_code:0},data:{audio:mp3.toString('hex')}});
    throw Error('UNEXPECTED_PROVIDER');
  };
  const {setup,call,request}=await service(undefined,undefined,mock);
  const {session}=await setup();
  await installZip(call,await pack());
  const [item]=await call(session+'/ui/components','POST',{...plugin,version:(await call(session+'/ui')).ui.find((r:{providerId:string})=>r.providerId===plugin.providerId).version,
    components:[{id:'Demo',path:'components/Scene.tsx'}]});
  const headers={'X-SR-Binding':item.binding.token};
  const image=await call('/api-model-configs','POST',imageConfig);
  const watch=stream(await request(session+'/events'));
  async function phases(source:typeof watch,op:string,provider:{providerType:string;providerId:string},invocationId:string){
    for(const [index,name] of ['created','persisted','completed'].entries()){
      const notice=await source.until('session.event');
      expect(notice).toMatchObject({provider,event:op+'.'+name,data:{
        componentId:'Demo',invocationId,seq:index+1,
      }});
    }
  }
  const response=await call('/capabilities/image','POST',{modelConfigId:image.id,prompt:'饭'},headers);
  expect(response.result.images).toHaveLength(1);
  await phases(watch,'image',plugin,response.invocationId);
  expect(watch.events.map(e=>e.event)).toEqual(Array(3).fill('session.event'));
  const path=response.result.images[0].replace('sr-asset://','/assets/plugins/demo/test/');
  const generated=await call(session+'/assets/get','POST',{...plugin,expectedVersion:item.version,uri:response.result.images[0]},headers);
  expect(Buffer.from(await (await request(generated.url)).arrayBuffer())).toEqual(png);
  const head=await request(path,'HEAD');
  expect(head.status).toBe(200);
  expect(head.headers.get('content-length')).toBe(String(png.length));
  expect((await head.arrayBuffer()).byteLength).toBe(0);
  const partial=await request(path,'GET',undefined,{Range:'bytes=1-4'});
  expect(partial.status).toBe(206);
  expect(Buffer.from(await partial.arrayBuffer())).toEqual(png.subarray(1,5));
  expect((await request(path,'GET',undefined,{'If-None-Match':head.headers.get('etag')!})).status).toBe(304);
  expect((await request(path,'GET',undefined,{Range:'bytes=999-'})).status).toBe(416);
  expect((await request('/assets/plugins/demo/test/runtime/main.js')).ok).toBe(false);
  const voice=await call('/api-model-configs','POST',{...imageConfig,providerId:'minimax-cn',modelId:'speech-2.8-hd'});
  expect((await call('/api-model-configs/'+voice.id+'/parameters?operation=tts')).requestSchema).toBeTruthy();
  const output=await call('/capabilities/tts','POST',{modelConfigId:voice.id,text:'你好',voiceId:'sample'},headers);
  await phases(watch,'tts',plugin,output.invocationId);
  const file=output.result.audio.replace('sr-asset://','/assets/plugins/demo/test/');
  expect(Buffer.from(await (await request(file)).arrayBuffer())).toEqual(mp3);
  const dest='/assets/plugins/demo/test/assets/name.png';
  expect((await request(dest,'POST',png,headers)).status).toBe(201);
  expect((await request(dest,'POST',Buffer.from('no'),headers)).ok).toBe(false);
  expect(Buffer.from(await (await request(dest)).arrayBuffer())).toEqual(png);
  expect((await request('/assets/worlds/demo/assets/name.png','POST',png,headers)).status).toBe(403);
  expect((await call(session+'/threads/main/runs')).items).toHaveLength(1);
  await watch.cancel();

  const world=card('media-demo'),zip=new ZipFile(),body=buffer(zip.outputStream);
  Object.assign(world.data,{ui:{components:[{id:'Demo',path:'sr-asset://components/Demo.tsx'}],
    slots:[{id:'demo',slot:'header',component:'Demo',name:'Demo'}]}});
  zip.addBuffer(Buffer.from(JSON.stringify(world)),'world.json');
  zip.addBuffer(Buffer.from('export default ()=>null;'),'components/Demo.tsx');
  zip.end();
  await call('/worlds/import','POST',await body);
  const second='/sessions/'+(await call('/world-sessions','POST',{...choice,worldId:world.data.id})).sessionId;
  const identity={providerType:'world',providerId:world.data.id};
  const view=(await call(second+'/ui')).ui.find((r:{providerType:string})=>r.providerType==='world');
  const [component]=await call(second+'/ui/components','POST',{...identity,version:view.version,components:view.components});
  const bound={'X-SR-Binding':component.binding.token};
  const events=stream(await request(second+'/events'));
  const art=await call('/capabilities/image','POST',{modelConfigId:image.id,prompt:'world'},bound);
  await phases(events,'image',identity,art.invocationId);
  const speech=await call('/capabilities/tts','POST',{modelConfigId:voice.id,text:'世界',voiceId:'sample'},bound);
  await phases(events,'tts',identity,speech.invocationId);
  await events.cancel();
});
async function themeZip(version:string, name:string, reading?:string, id='paper'){
  const zip=new ZipFile(),body=buffer(zip.outputStream);
  const manifest={id,version,author:'Test',name:{'zh-CN':name,en:name,ja:name}};
  zip.addBuffer(Buffer.from(JSON.stringify(manifest)),'manifest.json');
  zip.addBuffer(Buffer.from('.theme-light { --accent: #735398 }'),'theme.css');
  if(reading!==undefined)zip.addBuffer(Buffer.from(reading),'reading.css');
  zip.end();
  return body;
}

test('manual theme imports replace the same ID across versions and update the accompanying reading style',async()=>{
  const {call,request}=await service();
  for(const [index,version] of ['1.0.0','2.0.0','2.0.0','1.0.0'].entries()){
    const name='Paper '+index, height='1.'+(5+index);
    const result=await call('/themes/import','POST',await themeZip(version,name,'p {line-height:'+height+'}'));
    expect(result.items).toContainEqual(expect.objectContaining({id:'paper',name}));
    expect(result.readingStyle.id).toBe('theme-paper');
    expect((await call('/markdown-styles/theme-paper')).css).toContain(height);
  }
  const before=await call('/themes'),reading=await call('/markdown-styles/theme-paper');
  expect((await request('/themes/import','POST',await themeZip('3.0.0','Broken','@import "bad";'))).status).toBe(400);
  expect((await request('/themes/import','POST',await themeZip('1.0.0','Builtin',undefined,'warm-white'))).status).toBe(409);
  expect(await call('/themes')).toEqual(before);
  expect(await call('/markdown-styles/theme-paper')).toEqual(reading);
  await call('/themes/import','POST',await themeZip('3.0.0','No companion'));
  expect((await call('/themes')).items).toContainEqual(expect.objectContaining({id:'paper',name:'No companion'}));
  expect(await call('/markdown-styles/theme-paper')).toEqual(reading);
});

test('startup theme installation preserves an existing manual import and its reading style',async()=>{
  const {server,options,call}=await service();
  await call('/themes/import','POST',await themeZip('1.0.0','Local','p {line-height:1.6}'));
  await server.close();
  const next=await service(undefined,undefined,undefined,options);
  expect((await next.call('/themes')).items).toContainEqual(expect.objectContaining({id:'paper',name:'Local'}));
  expect((await next.call('/markdown-styles/theme-paper')).css).toContain('1.6');
});

test('style imports are scoped, invalid styles leave previous values and defaults intact',async()=>{
  const {root,call,request,options}=await service();
  const importStyle=(text:string)=>{
    const form=new FormData();
    form.set('file',new Blob([text]),'reader.css');
    return fetch(root+'/markdown-styles/import',{method:'POST',body:form,headers:{origin:options.webOrigin}});
  };
  expect((await importStyle('p {line-height:1.7}')).status).toBe(201);
  const before=await call('/markdown-styles/reader');
  expect(before.css).toContain('.sr-markdown');
  expect((await importStyle('p {line-height:1.9}')).status).toBe(409);
  expect((await importStyle('@import "https://example.org/unknown";')).status).toBe(400);
  expect(await call('/markdown-styles/reader')).toEqual(before);
  expect((await request('/themes/neutral-gray','DELETE')).ok).toBe(false);
  expect((await request('/themes/import','POST',Buffer.from('broken'))).ok).toBe(false);
  expect((await call('/themes')).items).toMatchObject([{id:'neutral-gray'},{id:'warm-white'}]);
  await call('/markdown-styles/reader','DELETE');
  expect((await call('/markdown-styles')).items).toHaveLength(0);
});

test('world asset URLs follow the database release through downgrade and same-version replacement',async()=>{
  const {call,request}=await service();
  async function install(version:string,content:string){
    const data=card('versioned'),zip=new ZipFile();
    data.data.publication.release.version=version;
    zip.addBuffer(Buffer.from(JSON.stringify(data)),'world.json');
    zip.addBuffer(Buffer.from(content),'assets/example.txt');
    zip.end();
    const bytes=await buffer(zip.outputStream);
    const {conflict}=await call('/worlds/import','POST',bytes);
    if(conflict){
      const choice={action:'replace',token:conflict.token,targetId:'versioned'};
      await call('/worlds/import?decision='+encodeURIComponent(JSON.stringify(choice)),'POST',bytes);
    }
    const response=await request('/assets/worlds/versioned/assets/example.txt');
    expect(await response.text()).toBe(content);
    expect((await request('/assets/worlds/versioned/2.0.0/assets/example.txt')).ok).toBe(false);
  }
  await install('2.0.0','higher');
  await install('1.0.0','current');
  await install('1.0.0','replaced');
});
