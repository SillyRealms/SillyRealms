import {createHmac,randomBytes} from 'node:crypto';
import type {RunDataPage} from '@sillyrealms/contracts/session-events';
import {ensure,id,pageSize,type Page,type Json} from './types.js';
import type {Store} from './store/index.js';

// HTTP pages outlive one history window. Bind both edges to the original runs.
type Edge={id:string;seq:number};
export function runDataPages(){
  const secret=randomBytes(32);
  return (s:Store,namespace:string,{key,limit=32,cursor}:Page & {key:string}):RunDataPage=>{
    const {sessionId,threadId}=s.target;
    ensure(pageSize(limit)<=100,'INVALID_PAGE');
    const scope=JSON.stringify([sessionId,threadId,id(namespace),id(key)]);
    const sign=(raw:string)=>createHmac('sha256',secret).update(scope).update(raw).digest('base64url');
    s.thread();
    let top:Edge,through:number;
    if(cursor!==undefined){
      const [raw,signature,...extra]=cursor.split('.');
      ensure(!!raw&&!extra.length&&signature===sign(raw),'INVALID_CURSOR');
      const [upper,last]=JSON.parse(Buffer.from(raw,'base64url').toString()) as [Edge,Edge];
      for(const edge of [upper,last])ensure(s.dataRows.contains(edge),'INVALID_CURSOR');
      top=upper;
      through=last.seq-1;
    }else{
      const tail=s.dataRows.latest();
      if(!tail)return {items:[],nextCursor:null};
      through=tail.seq;
      top=tail;
    }
    const rows=s.dataRows.page(namespace,key,through,limit+1);
    let nextCursor:string|null=null;
    if(rows.length>limit){
      rows.pop();
      const last=rows.at(-1)!;
      const raw=Buffer.from(JSON.stringify([top,{id:last.runId,seq:last.seq}])).toString('base64url');
      nextCursor=raw+'.'+sign(raw);
    }
    return {items:rows.map(({runId,value,version})=>({runId,key,value:JSON.parse(value) as Json,version})),nextCursor};
  };
}
