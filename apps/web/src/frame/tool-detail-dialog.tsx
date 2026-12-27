import {memo,useEffect,useId,useLayoutEffect,useRef,useState} from 'react';
import {useTranslation} from 'react-i18next';
import {Braces,ChevronLeft,ChevronRight,ChevronUp,Copy,Wrench,X} from 'lucide-react';
import type {RunView,ToolDetail,ToolView} from '@sillyrealms/contracts/session-events';
import {copyWithEvent} from './turn-actions.js';
import type {toolDetails} from './tool-detail.js';

type Details=ReturnType<typeof toolDetails>;
type Result=Exclude<ToolView,{status:'running'}>;

const DetailBody=memo(function DetailBody({runId,threadId,tool,details}:{
  runId:string;threadId:string;tool:Result;details:Details;
}){
  const {t}=useTranslation('stage');
  const {assistantEntryId,resultEntryId,toolCallId}=tool;
  const [attempt,retry]=useState(0);
  const [value,setValue]=useState<ToolDetail|null>();
  const [expanded,expand]=useState(false);
  const [copied,setCopied]=useState(false);
  const content=useRef<HTMLDivElement>(null);
  const argsId=useId();
  useEffect(()=>{
    const controller=new AbortController();
    const {signal}=controller;
    details.load({threadId,runId,assistantEntryId,resultEntryId,toolCallId},signal).then(
      data=>{if(!signal.aborted)setValue(data);},
      ()=>{if(!signal.aborted)setValue(null);});
    return ()=>controller.abort();
  },[details,threadId,runId,assistantEntryId,resultEntryId,toolCallId,attempt]);
  useEffect(()=>{
    if(!copied)return;
    const timer=setTimeout(()=>setCopied(false),1500);
    return ()=>clearTimeout(timer);
  },[copied]);

  if(!value)return <div className="sr-tool-feedback" role="status">
    {value===null?<>{t('tools.error')}<button type="button" onClick={()=>{setValue(undefined);retry(n=>n+1);}}>
      {t('common.retry')}</button></>:t('common.loading')}
  </div>;
  const text=value.content.map(block=>block.text).join('\n\n');
  async function copy(){
    if(!copyWithEvent(text)){
      try{await navigator.clipboard.writeText(text);}
      catch{
        if(content.current)window.getSelection()?.selectAllChildren(content.current);
        return;
      }
    }
    setCopied(true);
  }
  // Emphasize standalone bracketed titles while keeping the result literal and selectable.
  const sections=text.split(/(^【[^\r\n】]{1,120}】$)/mu);
  return <>
    <div className="sr-tool-content" ref={content} data-sr-local-scroll="" tabIndex={0}>
      {text?sections.map((part,i)=>i%2?<strong key={i}>{part}</strong>:part):t('tools.empty')}
    </div>
    <div className="sr-tool-controls">
      <button type="button" aria-expanded={expanded} aria-controls={argsId} onClick={()=>expand(v=>!v)}>
        <Braces/>{t('tools.args')}<ChevronUp/>
      </button>
      <button type="button" disabled={!text} onClick={()=>void copy()} aria-live="polite">
        <Copy/>{t(copied?'turn.copied':'tools.copy')}
      </button>
    </div>
    <pre id={argsId} className="sr-tool-args" hidden={!expanded} data-sr-local-scroll="" tabIndex={0}>
      {expanded&&JSON.stringify(value.arguments,null,2)}
    </pre>
  </>;
});

export function ToolDetailDialog({run,resultId,close,details}:{
  run:RunView;resultId:string;close:()=>void;details:Details;
}){
  const {t}=useTranslation('stage');
  const [id,select]=useState(resultId);
  const ref=useRef<HTMLDialogElement>(null);
  const label=useId();
  const index=run.tools.findIndex(tool=>tool.status!=='running'&&tool.resultEntryId===id);
  const current=run.tools[index];
  const previous=run.tools[index-1],next=run.tools[index+1];
  useLayoutEffect(()=>{
    const dialog=ref.current;
    if(!dialog)return;
    dialog.showModal();
    return ()=>dialog.close();
  },[]);
  if(!current||current.status==='running')return null;
  return <dialog className="sr-tool-dialog" ref={ref} aria-labelledby={label}
    onCancel={event=>{event.preventDefault();close();}}
    onClick={event=>{
      if(event.target!==event.currentTarget)return;
      const rect=event.currentTarget.getBoundingClientRect();
      if(event.clientX<rect.left||event.clientX>rect.right||event.clientY<rect.top||event.clientY>rect.bottom)close();
    }}>
    <header>
      <Wrench/>
      <h2 id={label}>{current.label}</h2>
      {run.tools.length>1&&<>
        <button type="button" aria-label={t('tools.previous')} disabled={!previous||previous.status==='running'}
          onClick={()=>previous&&previous.status!=='running'&&select(previous.resultEntryId)}><ChevronLeft/></button>
        <span aria-live="polite">{index+1} / {run.tools.length}</span>
        <button type="button" aria-label={t('tools.next')} disabled={!next||next.status==='running'}
          onClick={()=>next&&next.status!=='running'&&select(next.resultEntryId)}><ChevronRight/></button>
        <i aria-hidden="true"/>
      </>}
      <button type="button" aria-label={t('turn.close')} onClick={close}><X/></button>
    </header>
    <DetailBody key={id} runId={run.id} threadId={run.threadId} tool={current} details={details}/>
  </dialog>;
}
