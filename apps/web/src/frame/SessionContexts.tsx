import {providerKey,sameProvider,type ProviderRef} from '@sillyrealms/contracts/plugin';
import {type ReactNode,useEffect,useId,useLayoutEffect,useMemo,useRef,useState} from 'react';
import {useTranslation} from 'react-i18next';
import {z} from 'zod';
import {ChevronDown,ChevronLeft,FileText,Layers3,X} from 'lucide-react';
import type {Runtime} from '@sillyrealms/sdk/runtime';
import type {ContextList,ContextItem,ContextDetail,ThreadRef} from '@sillyrealms/contracts/session-events';
import css from './SessionContexts.module.css';

type Props={runtime:Runtime;sessionId:string;close:()=>void};
type Page={items:ThreadRef[];nextCursor:string|null};
type Row={id:string;item:ContextItem;count:number};
type Group={provider:ProviderRef;items:Map<string,Row>};
const materialTool={providerType:'world',toolName:'read_materials'} as const;
const material=z.object({
  id:z.string().min(1),type:z.enum(['character','lorebook']),title:z.string().min(1),
});

function entries(row:ContextList['items'][number]):ContextItem[]{
  if(row.key!==undefined)return [row];
  const {providerType,providerId,toolName,data}=row.provider;
  if(providerType!==materialTool.providerType||toolName!==materialTool.toolName||!Array.isArray(data?.items))return [];
  const items=new Map<string,ContextItem>();
  for(const value of data.items){
    const parsed=material.safeParse(value);
    if(!parsed.success)continue;
    const {id,type,title}=parsed.data,key=type+':'+id;
    // Repeated IDs in one tool call are a single load.
    if(!items.has(key))items.set(key,{...row,provider:{providerType,providerId},key,title});
  }
  return [...items.values()];
}

function bySource(items:ContextList['items']){
  const sources=new Map<string,Group>();
  for(const item of items.flatMap(entries)){
    const {provider,key}=item,providerId=providerKey(provider);
    let group=sources.get(providerId);
    if(!group){
      group={provider,items:new Map()};
      sources.set(providerId,group);
    }
    const id=JSON.stringify([provider.providerType,provider.providerId,key]);
    group.items.set(id,{id,item,count:(group.items.get(id)?.count??0)+1});
  }
  return [...sources.values()];
}

function Retry({retry}:{retry:()=>void}){
  const {t}=useTranslation('sessions');
  return <span className={css.notice} role="alert">{t('ctxError')} <button type="button" onClick={retry}>{t('common:retry')}</button></span>;
}

function Entry({runtime,threadId,item}:{runtime:Runtime;threadId:string;item:ContextItem}){
  const {t}=useTranslation('sessions');
  const [result,set]=useState<ContextDetail|null>();
  const [attempt,retry]=useState(0);
  const {entryId}=item;
  useEffect(()=>{
    const controller=new AbortController(),{signal}=controller;
    set(undefined);
    void runtime.invoke<ContextDetail>('platform','contexts.detail',{threadId,entryId},{signal}).then(
      value=>{if(!signal.aborted)set(value);},()=>{if(!signal.aborted)set(null);});
    return ()=>controller.abort();
  },[threadId,entryId,runtime,attempt]);
  return <article className={css.entry} tabIndex={0} data-sr-local-scroll="">
    <h3>{item.title??t('ctxOld')}</h3>
    <div className={css.meta}>
      {item.provider.providerId&&<span>{item.provider.providerId}</span>}
    </div>
    {(item.key||result?.detail)&&<dl>
      {item.key&&<><dt>{t('ctxKey')}</dt><dd>{item.key}</dd></>}
      {result?.detail&&<><dt>{t('ctxDetail')}</dt><dd>{result.detail}</dd></>}
    </dl>}
    {result?<div className={css.content}>{result.content}</div>:result===null?
      <Retry retry={()=>retry(n=>n+1)}/>:<span role="status">{t('common:loading')}</span>}
  </article>;
}

function Source({group,name,selected,choose}:{
  group:Group;name:string;selected:string|undefined;choose:(id:string)=>void;
}){
  const {t}=useTranslation('sessions');
  const [expanded,toggle]=useState(true);
  return <section>
    <button className={css.source} title={group.provider.providerId} type="button" aria-expanded={expanded} onClick={()=>toggle(!expanded)}>
      <ChevronDown size={16}/><strong>{name}</strong><span>{group.items.size}</span>
    </button>
    {expanded&&[...group.items.values()].map(({id,item,count})=>
      <button type="button" className={css.item} key={id} aria-current={id===selected} onClick={()=>choose(id)}>
        <FileText size={15}/><span>{item.title??t('ctxOld')}</span>{count>1&&<small>×{count}</small>}
      </button>)}
  </section>;
}

function ThreadContents({runtime,sessionId,threadId,children}:{runtime:Runtime;sessionId:string;threadId:string;children:ReactNode}){
  const {t}=useTranslation('sessions');
  const [list,set]=useState<ContextList|null>();
  const [revision,refresh]=useState(0);
  const [selected,select]=useState<string>();
  const [reading,read]=useState(false);
  const body=useRef<HTMLDivElement>(null);
  useLayoutEffect(()=>{
    const view=body.current;
    if(!view||!view.querySelector('button[data-back]')?.getClientRects().length)return;
    view.querySelector<HTMLElement>(reading?'article':'[aria-current=true]')?.focus();
  },[reading,selected]);
  const groups=useMemo(()=>bySource(list?.items??[]),[list]);
  const active=selected?groups.find(g=>g.items.has(selected))?.items.get(selected)?.item:undefined;
  useEffect(()=>{
    let timer:ReturnType<typeof setTimeout>|undefined;
    const off=runtime.subscribe(e=>{
      if(e.provider!==null||!('sessionId' in e.data)||e.data.sessionId!==sessionId||!('threadId' in e.data)||e.data.threadId!==threadId)return;
      if(e.event==='run.tool'){
        if(e.data.tool.status!=='success')return;
      }else if(!['run.created','run.compacted','run.settled','run.settlement_failed','run.deleted'].includes(e.event))return;
      timer??=setTimeout(()=>{timer=undefined;refresh(n=>n+1);},45);
    });
    return ()=>{off();clearTimeout(timer);};
  },[runtime,sessionId,threadId]);
  useEffect(()=>{
    const controller=new AbortController(),{signal}=controller;
    void runtime.invoke<ContextList>('platform','contexts.list',{threadId,tool:materialTool},{signal}).then(
      value=>{if(!signal.aborted)set(value);},()=>{if(!signal.aborted)set(null);});
    return ()=>controller.abort();
  },[runtime,threadId,revision]);
  const toolbar=<div className={css.toolbar}>{children}
    {list&&<span className={css.count}>{t('ctxCounts',{sources:groups.length,total:groups.reduce((n,g)=>n+g.items.size,0)})}</span>}
  </div>;
  if(!list)return <>{toolbar}<div className={css.empty} role="status">{list===null?<Retry retry={()=>refresh(n=>n+1)}/>:t('common:loading')}</div></>;
  if(!groups.length)return <>{toolbar}<div className={css.empty} role="status"><Layers3/>
    {selected&&<span>{t('ctxExpired')}</span>}{t('ctxEmpty')}</div></>;
  return <>{toolbar}<div ref={body} className={css.body} data-reading={reading}>
    <nav className={css.list} aria-label={t('ctxEntries')} data-sr-local-scroll="">
      {groups.map(group=><Source key={JSON.stringify(group.provider)} group={group}
        name={list.providerNames.find(d=>sameProvider(d,group.provider))?.name??group.provider.providerId}
        selected={selected} choose={id=>{select(id);read(true);}}/>)}
    </nav>
    <div className={css.reader}>
      <button type="button" data-back="" className={css.back} onClick={()=>read(false)}><ChevronLeft size={16}/>{t('ctxBack')}</button>
      {active?<Entry key={active.entryId} runtime={runtime} threadId={threadId} item={active}/>:
        <div className={css.empty} role="status"><FileText/>{t(selected?'ctxExpired':'ctxSelect')}</div>}
    </div>
  </div></>;
}

export function SessionContexts({runtime,sessionId,close}:Props){
  const {t}=useTranslation('sessions');
  const ref=useRef<HTMLDialogElement>(null),label=useId();
  const [thread,select]=useState('main');
  const [threads,set]=useState(['main']);
  const [revision,refresh]=useState(0);
  const [error,fail]=useState(false),[removed,notify]=useState(false);
  useLayoutEffect(()=>{
    const dialog=ref.current!;
    const measure=()=>dialog.style.setProperty('--visible-height',(visualViewport?.height??innerHeight)+'px');
    measure();
    dialog.showModal();
    visualViewport?.addEventListener('resize',measure);
    return ()=>{visualViewport?.removeEventListener('resize',measure);dialog.close();};
  },[]);
  useEffect(()=>runtime.subscribe(e=>{
    if(e.provider!==null||!('sessionId' in e.data)||e.data.sessionId!==sessionId||
      (e.event!=='thread.created'&&e.event!=='thread.deleted'))return;
    if(e.event==='thread.deleted'&&e.data.threadId===thread){select('main');notify(true);}
    refresh(n=>n+1);
  }),[runtime,sessionId,thread]);
  useEffect(()=>{
    const controller=new AbortController(),{signal}=controller;
    async function load(){
      const ids=new Set(['main']);
      let cursor:string|null=null;
      do {
        const page:Page=await runtime.invoke<Page>('platform','threads.list',{limit:100,...cursor&&{cursor}},{signal});
        if(signal.aborted)return;
        for(const item of page.items)ids.add(item.id);
        cursor=page.nextCursor;
      }while(cursor);
      set([...ids]);
    }
    fail(false);
    void load().catch(()=>{if(!signal.aborted)fail(true);});
    return ()=>controller.abort();
  },[runtime,revision]);
  const title=(id:string)=>id==='main'?t('ctxMain'):id;
  return <dialog ref={ref} className={css.dialog} aria-labelledby={label} data-context-dialog=""
    onKeyDown={e=>{
      // Native modal focus can still move out of an iframe into its host.
      if(e.key!=='Tab')return;
      const stops=[...e.currentTarget.querySelectorAll<HTMLElement>('button,select,[tabindex="0"]')]
        .filter(el=>el.getClientRects().length);
      const [first]=stops,last=stops.at(-1);
      if(e.target===(e.shiftKey?first:last)){
        e.preventDefault();
        (e.shiftKey?last:first)?.focus();
      }
    }}
    onCancel={e=>{e.preventDefault();close();}} onClick={e=>{
      if(e.target!==e.currentTarget)return;
      const {left,top,bottom,right}=e.currentTarget.getBoundingClientRect();
      if(e.clientX<left||e.clientX>right||e.clientY<top||e.clientY>bottom)close();
    }}>
    <header><Layers3 size={20}/><h2 id={label}>{t('context')}</h2>
      <button type="button" aria-label={t('common:closeDialog')} onClick={close}><X size={19}/></button>
    </header>
    <ThreadContents key={thread} threadId={thread} runtime={runtime} sessionId={sessionId}>
      <span>{t('ctxThread')}</span>
      {threads.length===1?<strong>{title(thread)}</strong>:
        <select aria-label={t('ctxThread')} title={thread} value={thread} onChange={e=>{select(e.target.value);notify(false);}}>
          {threads.map(id=><option value={id} key={id}>{title(id)}</option>)}
        </select>}
      {error?<Retry retry={()=>refresh(n=>n+1)}/>:removed&&<span role="status">{t('ctxDeleted')}</span>}
    </ThreadContents>
  </dialog>;
}
