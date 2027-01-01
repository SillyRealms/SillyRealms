import {providerKey,sameProvider,type ProviderRef} from '@sillyrealms/contracts/plugin';
import {type ReactNode,useEffect,useId,useLayoutEffect,useMemo,useRef,useState} from 'react';
import {useTranslation} from 'react-i18next';
import {ChevronDown,ChevronLeft,FileText,Layers3,X} from 'lucide-react';
import type {Runtime} from '@sillyrealms/sdk/runtime';
import type {ContextList,ContextItem,ContextDetail,ThreadRef} from '@sillyrealms/contracts/session-events';
import css from './SessionContexts.module.css';

type Props={runtime:Runtime;sessionId:string;close:()=>void};
type Page={items:ThreadRef[];nextCursor:string|null};
type Group={provider:ProviderRef;items:Map<string,ContextItem[]>;count:number};

function bySource(items:ContextItem[]){
  const sources=new Map<string|null,Group>();
  for(const item of items){
    const {provider,key,entryId}=item,providerId=providerKey(provider);
    let group=sources.get(providerId);
    if(!group){
      group={provider,items:new Map(),count:0};
      sources.set(providerId,group);
    }
    const rows=group.items.get(key??entryId)??[];
    rows.push(item);
    group.items.set(key??entryId,rows);
    group.count++;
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
      <time>{new Date(item.timestamp).toLocaleString(runtime.locale)}</time>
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

function Source({group,name,selected,choose,locale}:{
  group:Group;name:string;selected:string|undefined;choose:(id:string)=>void;locale:string;
}){
  const {t}=useTranslation('sessions');
  const [expanded,toggle]=useState(true);
  const row=(item:ContextItem,caption:string)=><button type="button" className={css.item} key={item.entryId}
    aria-current={item.entryId===selected} onClick={()=>choose(item.entryId)}>
    <FileText size={15}/><span>{caption}</span>
  </button>;
  return <section>
    <button className={css.source} title={group.provider.providerId} type="button" aria-expanded={expanded} onClick={()=>toggle(!expanded)}>
      <ChevronDown size={16}/><strong>{name}</strong><span>{group.count}</span>
    </button>
    {expanded&&[...group.items].map(([key,rows])=>{
      const title=rows.at(-1)!.title??t('ctxOld');
      return rows.length===1?row(rows[0]!,title):
        <details key={key} className={css.repeats}>
          <summary>{title} · {rows.length}</summary>
          {rows.map(item=>row(item,new Date(item.timestamp).toLocaleString(locale)))}
        </details>;
    })}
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
  const active=list?.items.find(item=>item.entryId===selected);
  useEffect(()=>{
    let timer:ReturnType<typeof setTimeout>|undefined;
    const off=runtime.subscribe(e=>{
      if(e.provider!==null||!('sessionId' in e.data)||e.data.sessionId!==sessionId||!('threadId' in e.data)||e.data.threadId!==threadId)return;
      if(!['run.created','run.compacted','run.settled','run.settlement_failed','run.deleted'].includes(e.event))return;
      timer??=setTimeout(()=>{timer=undefined;refresh(n=>n+1);},45);
    });
    return ()=>{off();clearTimeout(timer);};
  },[runtime,sessionId,threadId]);
  useEffect(()=>{
    const controller=new AbortController(),{signal}=controller;
    void runtime.invoke<ContextList>('platform','contexts.list',{threadId},{signal}).then(
      value=>{if(!signal.aborted)set(value);},()=>{if(!signal.aborted)set(null);});
    return ()=>controller.abort();
  },[runtime,threadId,revision]);
  const toolbar=<div className={css.toolbar}>{children}
    {list&&<span className={css.count}>{t('ctxCounts',{sources:groups.length,total:list.items.length})}</span>}
  </div>;
  if(!list)return <>{toolbar}<div className={css.empty} role="status">{list===null?<Retry retry={()=>refresh(n=>n+1)}/>:t('common:loading')}</div></>;
  if(!groups.length)return <>{toolbar}<div className={css.empty} role="status"><Layers3/>
    {selected&&<span>{t('ctxExpired')}</span>}{t('ctxEmpty')}</div></>;
  return <>{toolbar}<div ref={body} className={css.body} data-reading={reading}>
    <nav className={css.list} aria-label={t('ctxEntries')} data-sr-local-scroll="">
      {groups.map(group=><Source key={JSON.stringify(group.provider)} group={group}
        name={list.providerNames.find(d=>sameProvider(d,group.provider))?.name??group.provider.providerId}
        locale={runtime.locale} selected={selected} choose={id=>{select(id);read(true);}}/>)}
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
      const stops=[...e.currentTarget.querySelectorAll<HTMLElement>('button,select,summary,[tabindex="0"]')]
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
