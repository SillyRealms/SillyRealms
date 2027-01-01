import {Navigate} from 'react-router-dom';
import {traces} from '../client/trace.js';
import {useEffect,useRef,useState,useMemo} from 'react';
import {PanelRight} from 'lucide-react';
import {useTranslation} from 'react-i18next';
import {SidebarToggle} from '../../ui/components/ui/SidebarToggle.js';
import {Button,IconButton} from '../../ui/components/ui/Button.js';
import {ErrorNotice} from '../../ui/app/ui.js';
import {themeClass} from '../../ui/theme-contract.js';
import {useManagement} from '../controls/management/ManagementData.js';
import {SessionPanel,useSessionPanel} from './SessionPanel.js';
import styles from '../../ui/styles/Sessions.module.css';
import {sameProvider} from '@sillyrealms/contracts/plugin';
import {keyOf} from '@sillyrealms/contracts/stage';
import type {SessionEvent} from '@sillyrealms/contracts/session-events';
import type {Deployment} from '@sillyrealms/contracts/deployment';
import {readLayouts,saveLayout,readStoryAfter,saveStoryAfter,readStoryRunAside,saveStoryRunAside} from './preferences.js';
import type {Surface,Feedback,UIControl} from '@sillyrealms/contracts/frame';
import {ServerError,type Client} from '../transport/http.js';
import {session,combine,consistent,stageView,type HostView} from '../client/session.js';
import {mount} from './channel.js';
import {drafts} from './draft.js';
import {ModelControls} from './ModelControls.js';

type Page={client:Client;deployment:Deployment;surface:Surface;sessionId:string};
export function StageHost({client,deployment,surface,sessionId}:Page){
  const {t}=useTranslation('sessions');
  const {refreshSessions,refreshModels}=useManagement();
  const panel=useSessionPanel();
  const trace=useMemo(()=>traces(client,sessionId),[client,sessionId]);
  const [rect,anchor]=useState<{x:number;y:number;width:number;height:number}|null>(null);
  const [status,label]=useState('connecting'),[ready,connected]=useState(false);
  const frame=useRef<HTMLIFrameElement>(null),write=useRef<(req:object)=>Promise<unknown>>(async()=>{});
  const [busy,setBusy]=useState(false),[errors,setErrors]=useState<Extract<Feedback,{type:'ui.instance.error'}>[]>([]);
  const [located,setLocated]=useState<Extract<Feedback,{type:'ui.located'}>>();
  const send=useRef<(msg:UIControl)=>void>(()=>{}),retry=useRef(()=>{});
  const currentSurface=useRef(surface);
  const updateSurface=useRef<(value:Surface)=>void>(()=>{});
  useEffect(()=>{currentSurface.current=surface;updateSurface.current(surface);},[surface]);
  const escape=useRef(()=>{});
  function locate(key:string|null){
    const row=view?.effectiveUI.slots.find(r=>keyOf(r)===key);
    const source=row&&view?.ui.find(d=>sameProvider(d,row));
    panel.setHighlightKey(key);setLocated(undefined);
    send.current({type:'ui.locate',target:row&&source?{providerType:row.providerType,providerId:row.providerId,id:row.id,version:source.version}:null});
  }
  escape.current=()=>{if(panel.highlightKey)locate(null);else panel.close();};
  useEffect(()=>{if(!panel.open||panel.tab!=='components')locate(null);},[panel.open,panel.tab]);
  const [directoryFailed,setDirectoryFailed]=useState(false);
  const [missing,setMissing]=useState(false);
  const [view,show]=useState<HostView>(),[error,fail]=useState(''),[attempt,reopen]=useState(0),[closed,disconnect]=useState(false);
  useEffect(()=>{
    const life=new AbortController(),{signal}=life;
    const api=session(client,sessionId,signal),draft=drafts(sessionId);
    const threadId='main',queued:SessionEvent[]=[];
    let current:HostView|undefined,writing=0;
    let activeRunId:string|null=null;
    let detailRead:AbortController|undefined,uiRead:AbortController|undefined;
    let needDetail=false,needUI=false;
    const restore=new Set<'storyAfterExpanded'|'storyRunAsideExpanded'>();
    const fatal=(e:Error)=>{panel.close();fail(e.message==='FRAME_PROTOCOL'?t('stage:ui.protocol'):e.message);disconnect(true);life.abort();};
    show(undefined);disconnect(false);connected(false);anchor(null);label('connecting');fail('');
    setErrors([]);setBusy(false);panel.setHighlightKey(null);
    function deliver(next:HostView,localObservation=false){
      if(signal.aborted)return;
      // Other windows can persist the next session preference but cannot start recording this one.
      if(current&&!localObservation)next={...next,runtimeConfig:{...next.runtimeConfig,observationEnabled:current.runtimeConfig.observationEnabled}};
      if(current?.runtimeConfig.apiModelConfigId&&next.runtimeConfig.apiModelConfigId===null)refreshModels();
      show(current=next);
      bridge.replace(stageView(next));
    }
    async function directory(cancel=signal){
      try{
        const result=await api.directory(cancel);
        if(!cancel.aborted)setDirectoryFailed(false);
        return result;
      }catch(e){
        if(signal.aborted||cancel.aborted)throw e;
        setDirectoryFailed(true);fail((e as Error).message);
        return {ui:[],uiErrors:[]};
      }
    }
    function invalidate(detail:boolean,ui:boolean){
      needDetail||=detail;needUI||=ui;
      if(current&&!signal.aborted)void refresh();
    }
    async function refresh(retry=true){
      if(!current||signal.aborted)return;
      const config=needDetail&&!writing,ui=needUI;
      if(!config&&!ui)return;
      if(config){detailRead?.abort();needDetail=false;}
      if(ui){uiRead?.abort();needUI=false;}
      const a=config?detailRead=new AbortController():undefined;
      const b=ui?uiRead=new AbortController():undefined;
      try{
        const [detail,dir]=await Promise.all([a&&api.read(a.signal),b&&directory(b.signal)]);
        if(signal.aborted)return;
        const nextDetail=detail&&!a?.signal.aborted?detail:current;
        const nextDir=dir&&!b?.signal.aborted?dir:current;
        if(nextDetail===current&&nextDir===current)return;
        if(!consistent(nextDetail,nextDir)){
          if(retry&&!writing){needDetail=true;needUI=true;return await refresh(false);}
          if(writing){needDetail=true;needUI=true;return;}
          fail(t('reenter'));setDirectoryFailed(true);
          deliver(combine(nextDetail,{ui:[],uiErrors:[]},threadId));
          return;
        }
        const next=combine(nextDetail,nextDir,threadId);
        if(nextDir!==current){
          setErrors(old=>old.filter(e=>next.ui.some(d=>sameProvider(d,e.target)&&d.version===e.target.version)));
          panel.setHighlightKey(null);bridge.send({type:'ui.locate',target:null});
        }
        deliver(next);
        if(nextDetail===detail&&!writing){
          for(const key of restore)bridge.send({type:'ui.story.restore',key,expanded:next.runtimeConfig[key]});
          restore.clear();
        }
      }catch(e){
        if(!signal.aborted&&!a?.signal.aborted&&!b?.signal.aborted)fail((e as Error).message);
        if(!signal.aborted&&a&&b&&a.signal.aborted&&!b.signal.aborted)invalidate(false,true);
        if(!signal.aborted&&a&&b&&!a.signal.aborted&&b.signal.aborted)invalidate(true,false);
      }
    }
    retry.current=()=>invalidate(false,true);
    async function writeConfig(change:object,expansion?:Extract<Feedback,{type:'ui.story.expanded'}>){
      if(signal.aborted||!current)return;
      if(detailRead)detailRead.abort();
      writing++;setBusy(true);fail('');
      try{
        const saved=await (expansion?api.saveExpansion(expansion.key,expansion.expanded):api.patch(change));
        if(expansion)restore.delete(expansion.key);
        if(!signal.aborted)deliver(combine({...current,...saved},current,threadId),'observationEnabled' in change);
        return saved;
      }catch(e){
        needDetail=true;
        if(expansion)restore.add(expansion.key);
        if('ui' in change){
          if(e instanceof ServerError&&e.message==='CONFIG_CONFLICT')needUI=true;
          if(!signal.aborted)fail(t('stage:ui.saveFailed'));
          return false;
        }
        throw e;
      }finally{
        if(!--writing&&!signal.aborted){setBusy(false);void refresh();}
      }
    }
    write.current=writeConfig;
    function event(e:SessionEvent){
      if(e.provider===null&&e.event==='session.configuration.updated')invalidate(true,false);
      if(!current){queued.push(e);return;}
      if(e.provider===null&&'threadId' in e.data&&e.data.threadId===threadId){
        if(e.event==='run.created'){
          activeRunId=e.data.runId;label('generating');
        }else if(e.event==='run.compacting'||e.event==='run.compacted'){
          if(activeRunId===e.data.runId)label(e.event==='run.compacting'?'summarizing':'generating');
        }else if(e.event==='run.settled'||e.event==='run.deleted'||e.event==='run.settlement_failed'){
          const id=e.event==='run.deleted'?e.data.deletedRunId:e.data.runId;
          if(activeRunId===id){activeRunId=null;label('connected');}
          if(e.event==='run.settlement_failed')fail(t('settlementFailed'));
          refreshSessions();
        }
      }
      bridge.send({type:'notification',...e});
    }
    const bridge=mount(frame.current!,deployment,client,life,{
      anchor,observing:()=>current?.runtimeConfig.observationEnabled??false,escape:()=>escape.current(),connected:()=>connected(true),
      fail:fatal,draft:draft.write,recovery:draft,
      feedback(msg){
        if(!current||signal.aborted)return;
        if(msg.type==='ui.layout.changed'){
          try{saveLayout(sessionId,msg.layout);}catch{fail(t('stage:ui.storage'));}
          return;
        }
        if(msg.type==='ui.story.expanded'){
          void writeConfig({},msg).catch(()=>{
            if(!signal.aborted)fail(t('stage:ui.saveFailed'));
          });
          return;
        }
        const target=msg.target;
        if(current.ui.find(d=>sameProvider(d,target))?.version!==target.version)return;
        if(msg.type==='ui.storyAfter.selected'||msg.type==='ui.storyRunAside.selected'){
          const aside=msg.type==='ui.storyRunAside.selected';
          const selected=keyOf(target);
          if(!current.ui.find(d=>sameProvider(d,target))?.slots.some(s=>s.id===target.id&&s.slot===(aside?'story.run.aside':'story.after'))||
            !current.effectiveUI.slots.some(c=>c.enabled&&keyOf(c)===selected))return;
          try{(aside?saveStoryRunAside:saveStoryAfter)(sessionId,selected);}catch{fail(t('stage:ui.storage'));}
          return;
        }
        if(msg.type==='ui.instance.error'){
          setErrors(old=>[...old.filter(e=>e.instance!==msg.instance),...msg.phase==='clear'?[]:[msg]]);
        }else setLocated(msg);
      }
    });
    send.current=bridge.send;
    async function enter(){
      const watch=await api.observe(trace.notify,()=>invalidate(false,true),()=>invalidate(true,true));
      void watch(event).then(()=>{throw Error('会话连接已断开，请重新读取会话。');}).catch(e=>{
        if(signal.aborted)return;
        bridge.send({type:'disconnected'});fatal(e);
      });
      let [detail,dir,history]=await Promise.all([api.read(),directory(),api.history(threadId)]);
      if(signal.aborted)return;
      if(!detail.runtimeConfig.apiModelConfigId){
        try{detail={...detail,...await api.patch({onlyIfModelUnset:true})};}
        catch(e){if(!signal.aborted)fail((e as Error).message);}
      }
      for(let i=0;i<2&&(needUI||needDetail||!consistent(detail,dir));i++){
        const both=!consistent(detail,dir);
        const reads=Promise.all([needDetail||both?api.read():detail,needUI||both?directory():dir]);
        needDetail=false;needUI=false;
        [detail,dir]=await reads;
      }
      if(signal.aborted)return;
      if(!consistent(detail,dir)){setDirectoryFailed(true);fail(t('reenter'));dir={ui:[],uiErrors:[]};}
      const initial=combine(detail,dir,threadId);
      activeRunId=history.activeRunId;
      show(current=initial);label(activeRunId?'generating':'connected');
      bridge.init({...currentSurface.current,kind:'session',layout:'fill',layouts:readLayouts(sessionId),storyAfterSelection:readStoryAfter(sessionId),storyRunAsideSelection:readStoryRunAside(sessionId),stage:stageView(initial),history,draft:draft.read(),recoveries:draft.recoveries()},[]);
      updateSurface.current=({locale,theme})=>bridge.send({type:'surface',locale,theme});
      for(const item of queued.splice(0)){
        if(item.provider===null&&item.event==='session.configuration.updated')bridge.send({type:'notification',...item});
        else event(item);
      }
      void refresh();
    }
    void enter().catch(e=>{
      if(signal.aborted)return;
      if(e instanceof ServerError&&['SESSION_NOT_FOUND','WORLD_SESSION_NOT_FOUND'].includes(e.message))setMissing(true);
      else fatal(e);
    });
    return ()=>{updateSurface.current=()=>{};life.abort();};
  },[client,sessionId,trace,attempt,deployment,refreshModels,refreshSessions]);
  async function patch(change:object){
    fail('');
    try{await write.current(change);return true;}catch(e){fail((e as Error).message);return false;}
  }
  if(missing)return <Navigate to="/worlds" replace/>;
  const title=view?.title??'';
  return <section ref={panel.container} className={styles.detail} data-session-detail={sessionId}>
    <div className={styles.workspace} data-docked={panel.open&&!panel.overlay} inert={panel.open&&panel.overlay}>
      <header inert={panel.open&&panel.overlay} className={styles.topbar+' '+themeClass('session-toolbar')}>
        <SidebarToggle/>
        <div className={styles.identity}><h1 title={title}>{title}</h1></div>
        <div className={styles.topActions}>
          <span role="status" className={styles.status} data-connected={!!view&&!closed}>
            <i aria-hidden/>{t(closed?'connecting':status)}
          </span>
          <IconButton disabled={!view||closed||panel.saving} aria-label={t('panel')} aria-controls="session-panel"
            aria-expanded={panel.open} onClick={panel.open?panel.close:panel.show}>
            <PanelRight aria-hidden="true" strokeWidth={1.6} size={19}/>
          </IconButton>
        </div>
      </header>
      {error&&<div role="alert"><ErrorNotice message={error}/><Button onClick={()=>closed?reopen(attempt+1):directoryFailed?(fail(''),retry.current()):fail('')}>{closed?t('reenter','重新进入'):directoryFailed?t('common:retry'):t('common:close')}</Button></div>}
      <div className={styles.stageSlot}>
        <iframe ref={frame} key={sessionId+':'+attempt} title="会话舞台" sandbox="allow-scripts allow-same-origin" referrerPolicy="origin"/>
        {view&&ready&&<ModelControls rect={rect} session={view} patch={patch} disabled={closed}/>}
      </div>
    </div>
    {view&&!closed&&<SessionPanel busy={busy||closed} errors={errors} located={located} locate={locate} retry={instance=>instance?send.current({type:'ui.retry',instance}):retry.current()} trace={trace} panel={panel} view={view} write={change=>write.current(change)}/>}
  </section>;
}
