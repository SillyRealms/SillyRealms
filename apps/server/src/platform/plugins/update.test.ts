import {expect,it,vi} from 'vitest';
import {updateChecks} from './update.js';
import {createGitHub} from '../../infra/github/index.js';
import {createScratch} from '../../infra/files/scratch.js';

it('checks two repositories concurrently, coalesces callers, recovers from errors and stops on throttling',async()=>{
  const dir=await createScratch();
  const items=['one','two','three','four'].map(name=>{
    const id='demo/'+name;
    return {id,version:'1.0.0',install:{github:{repository:id,repositoryId:'1',commit:'0'.repeat(40)}}};
  });
  const events:string[]=[],aborted:string[]=[];
  let release!:()=>void;
  const gate=new Promise<void>(resolve=>release=resolve);
  const fetch=vi.spyOn(globalThis,'fetch').mockImplementation(async(request,init)=>{
    const id=String(request).split('/repos/')[1]!;
    events.push(id);
    if(id.startsWith('demo/two'))return new Promise<Response>((_,reject)=>{
      const signal=init!.signal!;
      signal.addEventListener('abort',()=>{aborted.push(id);reject(signal.reason);},{once:true});
    });
    await gate;
    return new Response(null,{status:id.startsWith('demo/one')?503:429});
  });
  try{
    const notify=vi.fn();
    const client=createGitHub(dir.root);
    const rows=new Map(items.map(row=>[row.id,row]));
    const checker=updateChecks(client,rows,notify,new AbortController().signal);
    const checking=checker.check(false),manual=checker.check();
    expect(events).toEqual(['demo/one/releases/latest','demo/two/releases/latest']);
    release();
    expect(await checking).toMatchObject({total:4,checked:0,failed:1,skipped:3,retryAt:expect.any(Number)});
    expect(await manual).toEqual(await checking);
    expect(events.slice(2)).toEqual(['demo/three/releases/latest']);
    expect(notify).not.toHaveBeenCalled();
    expect(aborted).toEqual(['demo/two/releases/latest']);
    for(const [,init] of fetch.mock.calls){
      expect(init?.redirect).toBe('manual');
      expect(init?.credentials).toBe('omit');
      const headers=new Headers(init?.headers);
      expect(headers.has('authorization')||headers.has('cookie')).toBe(false);
    }
  }finally{release();fetch.mockRestore();await dir.dispose();}
});

it('cannot revive a rejected hint when an earlier version check arrives late',async()=>{
  const dir=await createScratch();
  const github=createGitHub(dir.root);
  const id='demo/plugin',base='https://api.github.com/repos/'+id;
  const target={id,version:'1.0.0',install:{github:{repository:id,repositoryId:'12',commit:'a'.repeat(40)},
    check:{checkedAt:Date.now(),version:'1.1.0',releaseId:'123'}}};
  let reply!:(data:Response)=>void;
  const fetch=vi.spyOn(globalThis,'fetch').mockImplementation(()=>new Promise(resolve=>{reply=resolve;}));
  try{
    const checker=updateChecks(github,new Map([[id,target]]),vi.fn(),new AbortController().signal);
    const checking=checker.check();
    checker.invalidate(target,Error('PLUGIN_ORIGIN_CONFLICT'));
    reply(Response.json({url:base+'/releases/123',id:123,draft:false,prerelease:false,tag_name:'v1.1.0'}));
    expect(await checking).toMatchObject({total:1,checked:0,skipped:1});
    expect(target.install.check).toBeUndefined();
    expect(github.files.plugin(id).read()).toBeUndefined();
  }finally{fetch.mockRestore();await dir.dispose();}
});
