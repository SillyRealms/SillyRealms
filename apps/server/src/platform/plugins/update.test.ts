import {expect,it,vi} from 'vitest';
import {checkUpdates} from './update.js';

it('checks two repositories concurrently, overlaps metadata, recovers from errors and stops on throttling',async()=>{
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
    const saved:string[]=[];
    const checking=checkUpdates(items,new AbortController().signal,async({id},result)=>{
      saved.push(id+result.verified.commit);
    });
    expect(events).toEqual(['demo/one','demo/one/releases/latest','demo/two','demo/two/releases/latest']);
    release();
    await checking;
    expect(events.slice(4)).toEqual(['demo/three','demo/three/releases/latest']);
    expect(saved).toEqual([]);
    expect(aborted).toEqual(['demo/two','demo/two/releases/latest']);
    for(const [,init] of fetch.mock.calls){
      expect(init?.redirect).toBe('manual');
      expect(init?.credentials).toBe('omit');
      const headers=new Headers(init?.headers);
      expect(headers.has('authorization')||headers.has('cookie')).toBe(false);
    }
  }finally{release();fetch.mockRestore();}
});
