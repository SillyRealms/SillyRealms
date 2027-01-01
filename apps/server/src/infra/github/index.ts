import {z} from 'zod';
import {cache} from './cache.js';

const day=86_400_000;
const maxTimestamp=8_640_000_000_000_000;
const rate=z.strictObject({format:z.literal(1),at:z.int().nonnegative(),until:z.int().positive().max(maxTimestamp),count:z.int().min(1).max(7)});
export function fresh(checkedAt:number){
  const age=Date.now()-checkedAt;
  return age>=0&&age<=day;
}

async function rateMessage(res:Response){
  const reader=res.body?.getReader();
  if(!reader)return false;
  try{
    const bytes=new Uint8Array(8192);
    let length=0;
    while(length<bytes.length){
      const {value,done}=await reader.read();
      if(done)break;
      const chunk=value.subarray(0,bytes.length-length);
      bytes.set(chunk,length);
      length+=chunk.byteLength;
    }
    return /\b(?:secondary rate limit|rate limit exceeded|abuse detection)\b/i.test(
      new TextDecoder().decode(bytes.subarray(0,length)));
  }finally{await reader.cancel().catch(()=>{});reader.releaseLock();}
}

export type GitHub=ReturnType<typeof createGitHub>;
export function createGitHub(root:string){
  const files=cache(root);
  let limit=rate.safeParse(files.rate.read()).data;
  if(limit&&(limit.at>Date.now()||limit.until<=limit.at))limit=undefined;
  function retryAt(){
    return limit&&limit.until>Date.now()?limit.until:undefined;
  }
  function pause(when:number){
    const at=Date.now();
    const count=Math.min(7,(limit?.count??0)+1);
    const until=Math.max(limit?.until??0,when>at&&when<=maxTimestamp?when:at+60_000*2**(count-1));
    limit={format:1,at,until,count};
    files.rate.write(limit);
  }
  // Only GitHub REST consumes this quota. Asset hosts have independent errors.
  const request:typeof fetch=async(input,init)=>{
    if(retryAt())throw Error('GITHUB_RATE_LIMIT');
    const res=await fetch(input,init);
    const exhausted=res.headers.get('x-ratelimit-remaining')==='0';
    const reset=exhausted?Number(res.headers.get('x-ratelimit-reset'))*1000:0;
    const retry=res.headers.get('retry-after')?.trim();
    const deadline=retry&&/^\d+$/.test(retry)?Date.now()+Number(retry)*1000:Date.parse(retry??'');
    if(res.status===429||res.status===403&&(exhausted||Number.isFinite(deadline)||await rateMessage(res))){
      pause(Math.max(Number.isFinite(reset)?reset:0,Number.isFinite(deadline)?deadline:0));
      await res.body?.cancel().catch(()=>{});
      throw Error('GITHUB_RATE_LIMIT');
    }
    if(res.ok&&exhausted)pause(reset);
    else if(res.ok&&limit&&!retryAt()){
      limit=undefined;
      files.rate.remove();
    }
    return res;
  };
  return {files,retryAt,request};
}
