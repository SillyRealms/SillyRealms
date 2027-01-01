import {ZipFile} from '@sillyrealms/server/testing';
import {createHash} from 'node:crypto';
import {buffer} from 'node:stream/consumers';
import {vi,onTestFinished} from 'vitest';

export async function archive(entries:Record<string,string>){
  const zip=new ZipFile(),body=buffer(zip.outputStream);
  for(const [path,content] of Object.entries(entries))zip.addBuffer(Buffer.from(content),path);
  zip.end();
  return body;
}

// Only loopback requests go to the real network. GitHub fixtures exercise the production client.
export function releases(repo='alice/demo'){
  const state={
    version:'1.0.0',id:repo.toLowerCase(),repo,fullName:'',repositoryId:1234,
    tag:'',draft:false,prerelease:false,code:200,notes:'Initial release',
    releaseId:1200,assetId:2300,assetCount:1,sha256:'',asset:{} as Record<string,unknown>,wrapper:'',
    specVersion:'0.4',minHostVersion:'0.1.0',location:'',delay:undefined as ((signal:AbortSignal)=>Promise<void>)|undefined,
    downloadCode:200,beforeDownload:undefined as ((signal:AbortSignal)=>Promise<void>)|undefined,
    manifest(){
      return {specVersion:this.specVersion,id:this.id,name:'Memory',version:this.version,minHostVersion:this.minHostVersion,
        pages:{settings:'components/Settings.tsx'}};
    },
  };
  const requests:string[]=[],downloads:number[]=[];
  const files=new Map<string,Buffer>();
  const original=globalThis.fetch;
  const spy=vi.spyOn(globalThis,'fetch').mockImplementation(async(input,options)=>{
    const url=new URL(input instanceof Request?input.url:String(input));
    if(url.hostname==='127.0.0.1'||url.hostname==='localhost')return original(input,options);
    requests.push(url.href);
    const zip=files.get(url.href);
    if(zip){
      if(state.beforeDownload)await state.beforeDownload(options!.signal!);
      if(state.location&&url.hostname==='github.com'){
        files.set(state.location,zip);
        return Response.redirect(state.location,302);
      }
      if(state.downloadCode!==200)return new Response(null,{status:state.downloadCode});
      downloads.push(zip.length);
      return new Response(new Uint8Array(zip));
    }
    const base='/repos/'+state.repo;
    if(url.hostname!=='api.github.com'||!url.pathname.toLowerCase().startsWith(base.toLowerCase()))throw Error('UNEXPECTED_DESTINATION');
    const canonical=state.fullName||state.repo;
    const route=url.pathname.slice(base.length);
    if(!route)return Response.json({id:state.repositoryId,full_name:canonical,private:false});
    if(route!=='/releases/latest')throw Error('UNEXPECTED_REQUEST');
    if(state.delay)await state.delay(options!.signal!);
    if(state.code!==200)return new Response(null,{status:state.code});
    const tag=state.tag||'v'+state.version;
    const name=canonical.toLowerCase().replace('/','--')+'-'+tag.slice(1)+'.zip';
    const download='https://github.com/'+canonical+'/releases/download/'+tag+'/'+name;
    const bytes=await archive({[state.wrapper+'manifest.json']:JSON.stringify(state.manifest()),
      [state.wrapper+'components/Settings.tsx']:'export default ()=>null;'});
    files.set(download,bytes);
    state.sha256=createHash('sha256').update(bytes).digest('hex');
    const assets=Array.from({length:state.assetCount},(_,index)=>({id:state.assetId+index,name,state:'uploaded',size:bytes.length,
      digest:'sha256:'+state.sha256,browser_download_url:download,...state.asset}));
    return Response.json({id:state.releaseId,url:'https://api.github.com/repos/'+canonical+'/releases/'+state.releaseId,
      tag_name:tag,draft:state.draft,prerelease:state.prerelease,body:state.notes,target_commitish:'devel',assets});
  });
  onTestFinished(()=>{spy.mockRestore();});
  return {state,requests,downloads,url:'https://github.com/'+state.repo};
}
