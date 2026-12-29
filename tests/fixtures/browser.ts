import {createServer} from 'node:http';
import {once} from 'node:events';
import {readFile,readdir} from 'node:fs/promises';
import {join,extname} from 'node:path';
import {buffer} from 'node:stream/consumers';
import {onTestFinished} from 'vitest';
import {chromium} from 'playwright';
import {ZipFile} from '@sillyrealms/server/testing';
import {shopFixture} from './shop.js';
import {service} from './server.js';
import {modelServer} from './model-server.js';
// Preinstalled plugins are disabled until the user enables them.
export const shippedCommandCount=3;
export async function shippedGithub(){
  const manifest=JSON.parse(await readFile('apps/server/dist/bootstrap/index.json','utf8'));
  return (manifest.preinstalledPlugins as {id:string;version:string}[]).map(({id,version})=>({id,version,source:'github',enabled:false,error:null}))
    .sort((a,b)=>a.id<b.id?-1:1);
}
export async function bundle(name:string){
  if(name==='inn')return process.env.SR_TEST_WORLDS?readFile(join(process.env.SR_TEST_WORLDS,'小饭馆-SR-1.3.0.zip')):shopFixture();
  const root=join('distribution',name==='cream'?'builtin/themes':'preinstall/worlds',name);
  const zip=new ZipFile(),body=buffer(zip.outputStream);
  for(const e of await readdir(root,{recursive:true,withFileTypes:true})){
    if(!e.isFile())continue;
    const path=join(e.parentPath,e.name);
    zip.addBuffer(await readFile(path),path.slice(root.length+1).replace(/(\.(?:c?js|tsx))\.txt$/,'$1'));
  }
  zip.end();return body;
}
async function serve(side:string,api:()=>string){
  const server=createServer(async(req,res)=>{
    const path=new URL(req.url!,'http://localhost').pathname;
    const file=path==='/'?'/index.html':path;
    const types:Record<string,string>={'.wasm':'application/wasm','.html':'text/html','.js':'text/javascript','.css':'text/css','.svg':'image/svg+xml'};
    try{
      const data=await readFile(join('apps/web/dist',side,file));
      res.setHeader('Content-Type',types[extname(file)]??'application/octet-stream');
      res.end(file==='/index.html'?data.toString().replace('content="/api/v1"', 'content="'+api()+'"'):data);
    }catch{res.writeHead(404).end();}
  });
  server.listen(0,'127.0.0.1');
  await once(server,'listening');
  onTestFinished(()=>new Promise<void>(resolve=>{server.close(()=>resolve());server.closeAllConnections();}));
  return 'http://127.0.0.1:'+(server.address() as {port:number}).port;
}
export async function browser(answers:Parameters<typeof modelServer>=['ok'],assetRoot?:string,mediaFetch?:typeof fetch){
  const model=await modelServer(...answers);
  let api='';
  const webOrigin=await serve('host',()=>api),stageOrigin=await serve('frame',()=>api);
  const env=await service(model.url,undefined,mediaFetch,{webOrigin,stageOrigin,...assetRoot&&{assetRoot}});
  api=env.root;
  const app=await chromium.launch({headless:true,...process.platform==='darwin'&&{channel:'chrome'},args:['--enable-unsafe-swiftshader']});
  // Close document transports (including SSE and frame ports) before asking Chrome to exit.
  // Keep the process shutdown allowance separate from all action and assertion timeouts.
  onTestFinished(async()=>{
    try{await Promise.all(app.contexts().map(context=>context.close()));}
    finally{await app.close();}
  },30000);
  const context=await app.newContext({viewport:{width:1180,height:800}});
  const page=await context.newPage();
  page.setDefaultTimeout(9000);
  const requests:{path:string;method:string;body:string|null}[]=[],errors:string[]=[];
  page.on('pageerror',e=>{errors.push(e.message);console.error('PAGE',e.stack);});
  page.on('console',msg=>{if(msg.type()==='error'&&!msg.text().startsWith('Failed to load resource:'))console.warn('BROWSER',msg.text().slice(0,450));});
  page.on('request',r=>{if(r.url().startsWith(api))requests.push({path:r.url().slice(api.length),method:r.method(),body:r.postData()});});
  const frame=page.frameLocator('iframe');
  async function enter(id:string){
    await page.goto(webOrigin+'/?sessionId='+encodeURIComponent(id));
    await frame.getByLabel('输入消息').waitFor();
  }
  async function restart(){
    await env.server.close();
    const next=await service(model.url,undefined,mediaFetch,env.options);
    api=next.root;
    return next;
  }
  return {...env,webOrigin,stageOrigin,model,page,frame,enter,restart,requests,errors};
}
