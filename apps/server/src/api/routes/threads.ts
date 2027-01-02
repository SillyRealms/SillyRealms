import {providerKey,toolSelector,type ProviderRef} from '@sillyrealms/contracts/plugin';
import type {Hono,Context} from 'hono';
import {z} from 'zod';
import type {createSessionRuntime} from '../../platform/session-runtime/index.js';
import type {Threads} from '../../platform/threads/index.js';
import type {Bindings} from '../binding.js';
import type {ContextList,ToolDetailQuery} from '@sillyrealms/contracts/session-events';
import {management,type Access} from '../access.js';
import {id,json,page,dataPage,dataKey,dataQuery} from '../request.js';
import {ok} from '../response.js';

const base='/sessions/:id/threads',T=base+'/:threadId',R=T+'/runs/:runId';
const entryId=z.string().min(1);
const toolDetailQuery=z.strictObject({assistantEntryId:entryId,resultEntryId:entryId,toolCallId:entryId}) satisfies z.ZodType<ToolDetailQuery>;
const creation=z.strictObject({id:z.string().min(1)});
const version=dataKey.extend({version:z.int().nonnegative().optional()});
export function threadRoutes(api:Hono,access:Access,platform:Pick<ReturnType<typeof createSessionRuntime>,'createThread'|'removeThread'|'deleteTail'>,
  threads:Pick<Threads,'list'|'tip'|'showRun'|'showPage'|'contexts'|'contextDetail'|'toolDetail'|'displayUsage'|'runData'|'queryRunData'>,bindings:Bindings,
  providerNames:(ids:readonly ProviderRef[],sessionId:string)=>ContextList['providerNames']){
  const ref=async(c:Context)=>({sessionId:await access.check(c),threadId:id(c,'threadId')});
  api.post(base,async c=>{
    const session=await access.check(c);
    const thread=creation.parse(await json(c));
    platform.createThread(session,thread.id);
    return ok(thread,201);
  });
  api.get(base,async c=>{
    const result=threads.list(await access.check(c),page(c));
    return ok({items:result.items.map(({id})=>({id})),nextCursor:result.cursor??null});
  });
  api.get(T,async c=>{const t=await ref(c);threads.tip(t);return ok({id:t.threadId});});
  api.delete(T,async c=>{const t=await ref(c);platform.removeThread(t.sessionId,t.threadId);return ok({deleted:true});});
  api.delete(T+'/runs/tail',async c=>{
    const t=await ref(c);
    const params=new URL(c.req.url).searchParams;
    const runId=params.get('runId')??undefined;
    if(c.req.header('X-SR-Binding')!==undefined&&!runId)throw Error('INVALID_REQUEST');
    if(params.size&&(params.size!==1||!runId||runId.trim()!==runId)||
      c.req.raw.body&&(await c.req.arrayBuffer()).byteLength)throw Error('INVALID_REQUEST');
    return ok(platform.deleteTail(t.sessionId,t.threadId,runId));
  });
  api.get(T+'/runs',async c=>ok(threads.showPage(await ref(c),page(c))));
  api.post(R+'/tool-details',async c=>{
    management(c);
    const t=await ref(c);
    const query=toolDetailQuery.parse(await json(c));
    return ok(threads.toolDetail(t,id(c,'runId'),query));
  });
  api.get(R,async c=>ok(threads.showRun(await ref(c),id(c,'runId'))));
  api.get(T+'/contexts',async c=>{
    management(c);
    const target=await ref(c);
    const params=new URL(c.req.url).searchParams;
    if(params.size && params.size!==2)throw Error('INVALID_REQUEST');
    const entries=threads.contexts(target,params.size?toolSelector.parse(c.req.query()):undefined);
    const ids=new Map<string,ProviderRef>();
    for(const {provider} of entries.items){
      const {providerType,providerId}=provider;
      ids.set(providerKey(provider),{providerType,providerId});
    }
    return ok({...entries,providerNames:providerNames([...ids.values()],target.sessionId)} satisfies ContextList);
  });
  api.get(T+'/contexts/:entryId',async c=>{
    management(c);
    if(new URL(c.req.url).search)throw Error('INVALID_REQUEST');
    return ok(threads.contextDetail(await ref(c),id(c,'entryId')));
  });
  api.get(T+'/usage',async c=>ok(threads.displayUsage(await ref(c))));
  api.post(T+'/runs/data/query',async c=>{
    const t=await ref(c);
    const input=dataPage.parse(await json(c));
    const owner=bindings.read(c,t.sessionId);
    return ok(threads.queryRunData(t,owner.providerType+'/'+owner.providerId,dataQuery(input)));
  });
  for(const op of ['get','set','delete']){
    api.post(R+'/data/'+op,async c=>{
      const t=await ref(c);
      const input=await json(c);
      const {providerType,providerId}=bindings.read(c,t.sessionId);
      const rows=threads.runData(t,id(c,'runId'),providerType+'/'+providerId);
      if(op==='get')return ok(rows.get(dataKey.parse(input).key));
      if(op==='delete'){const a=version.parse(input);return ok({deleted:rows.delete(a.key,a.version)});}
      const a=version.extend({value:z.json()}).parse(input);
      return ok(rows.set(a.key,a.value,a.version));
    });
  }
}
