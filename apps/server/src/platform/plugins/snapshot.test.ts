import {createHash} from 'node:crypto';
import {buffer} from 'node:stream/consumers';
import {ZipFile} from 'yazl';
import {expect,it,onTestFinished,vi} from 'vitest';
import {pluginSpec} from '@sillyrealms/contracts/plugin';
import {fetchSnapshot,preinstalledPlugin,verifySnapshot} from './snapshot.js';
import {origin,latest,publicOrigin} from './github.js';

it('retains the exact commit of a pinned snapshot without projecting the archive hash as a Release asset',()=>{
  const github={repository:'Example/Memory',repositoryId:'123',commit:'1'.repeat(40)};
  const item=preinstalledPlugin.parse({...github,sha256:'2'.repeat(64),id:'example/memory',file:'example--memory.zip',version:'1.1.0'});
  expect(origin.parse(item)).toEqual(github);
  expect(publicOrigin(item)).toEqual({repository:github.repository,commit:github.commit});
});

it('locks distribution inputs to the exact Release asset and verifies the same bytes offline',async()=>{
  const repository='Example/Memory',id='example/memory',version='1.2.0';
  const zip=new ZipFile(),output=buffer(zip.outputStream);
  zip.addBuffer(Buffer.from(JSON.stringify({id,version,name:'Memory',specVersion:pluginSpec,
    pages:{settings:'components/Settings.tsx'}})),'manifest.json');
  zip.addBuffer(Buffer.from('export default ()=>null;'),'components/Settings.tsx');
  zip.end();
  const bytes=await output,sha256=createHash('sha256').update(bytes).digest('hex');
  const base='https://api.github.com/repos/'+repository;
  const name='example--memory-1.2.0.zip',url='https://github.com/'+repository+'/releases/download/v1.2.0/'+name;
  const asset={id:86,name,size:bytes.length,state:'uploaded',digest:'sha256:'+sha256,browser_download_url:url};
  const rel={id:23,url:base+'/releases/23',draft:false,prerelease:false,tag_name:'v'+version,target_commitish:'main'};
  const transport=vi.spyOn(globalThis,'fetch').mockImplementation(async(input,init)=>{
    expect(init).toMatchObject({redirect:'manual',credentials:'omit'});
    if(input===base)return Response.json({id:80,full_name:repository,private:false});
    if(input===base+'/releases/latest')return Response.json({...rel,assets:[asset]});
    if(input===url)return new Response(new Uint8Array(bytes));
    throw Error('UNEXPECTED_DESTINATION');
  });
  onTestFinished(()=>{transport.mockRestore();});
  const snapshot=await fetchSnapshot(repository);
  const github={repositoryId:'80',repository,releaseId:'23',assetId:'86',sha256};
  expect(snapshot.item).toEqual({...github,id,version,file:'example--memory.zip'});
  expect(origin.parse(snapshot.item)).toEqual(github);
  expect(snapshot.bytes).toEqual(bytes);
  await expect(verifySnapshot(snapshot.item,snapshot.bytes)).resolves.toMatchObject({id,version});
  expect(transport.mock.calls.map(([target])=>target)).toEqual([base,base+'/releases/latest',url]);
  asset.digest='sha256:'+'a'.repeat(64);
  await expect(fetchSnapshot(repository)).rejects.toThrow('PLUGIN_DIGEST_MISMATCH');
  asset.digest='sha256:'+sha256;
  asset.size++;
  await expect(fetchSnapshot(repository)).rejects.toThrow('PLUGIN_DIGEST_MISMATCH');
});

it('only requires release identity and version for discovery, and rejects a different release path',async()=>{
  const repository='Example/Memory',base='https://api.github.com/repos/'+repository;
  const signal=new AbortController().signal;
  const release={id:56,url:base+'/releases/56',tag_name:'v1.1.0',draft:false,prerelease:false};
  const request=vi.fn(async()=>Response.json(release));
  expect(await latest(repository.toLowerCase(),signal,request)).toEqual({releaseId:'56',version:'1.1.0'});
  expect(request).toHaveBeenCalledExactlyOnceWith(base.toLowerCase()+'/releases/latest',
    expect.objectContaining({credentials:'omit',redirect:'manual'}));
  release.url=base+'/releases/57';
  await expect(latest(repository,signal,request)).rejects.toThrow('PLUGIN_ORIGIN_CONFLICT');
});
