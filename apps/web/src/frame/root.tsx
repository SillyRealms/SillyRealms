import {TurnActions,type TurnPanel} from './turn-actions.js';
import {ToolDetailDialog} from './tool-detail-dialog.js';
import {TurnDialog} from './copy-dialog.js';
import {useEffect,useState,useSyncExternalStore} from 'react';
import type {RunView} from '@sillyrealms/contracts/session-events';
import '../ui/styles/tokens.css';
import '../ui/styles/components.css';
import '../ui/markdown/default.css';
import {applyLocale} from '../ui/i18n/instance.js';
import {installTooltips} from '../ui/index.js';
import {createRoot} from 'react-dom/client';
import {flushSync} from 'react-dom';
import {RuntimeContext,OwnerContext,useLive} from '@sillyrealms/sdk/runtime';
import type {Boot,Theme,FrameReply,StageUpdate,SidebarLayout} from '@sillyrealms/contracts/frame';
import {controls} from './controls.js';
import {connect} from './channel.js';
import {state,type State} from './state.js';
import {loader} from './loader.js';
import {Layout} from './layout.js';
import {Dynamic} from './extensions.js';
import {Boundary,Bound} from './boundaries.js';

const root=createRoot(document.getElementById('root')!);
const load=loader();
const life=new AbortController();
installTooltips(life.signal);
const channel=connect(receive);
let starting:Promise<void>|undefined;
let layouts:SidebarLayout[]=[],storyAfterSelection='',storyRunAsideSelection='';
let app:State|undefined;
window.addEventListener('pagehide',()=>{root.unmount();life.abort();},{once:true});
const owner={providerType:'platform' as const,providerId:'' as const,scope:'platform',signal:life.signal};
async function render(stage:StageUpdate,store:State){
  const {runtime}=store;
  runtime.mount=item=><Dynamic {...item}/>;
  runtime.renderToolDetail=(run,resultId,close)=>
    <ToolDetailDialog run={run} resultId={resultId} close={close} details={store.details}/>;
  runtime.renderActions=run=><Actions run={run} store={store}/>;
  flushSync(()=>{
    store.update(stage);
    root.render(<RuntimeContext.Provider value={runtime}><OwnerContext.Provider value={owner}>
      <Layout storyExpansion={stage.view.runtimeConfig} layouts={layouts} storyAfterSelection={storyAfterSelection} storyRunAsideSelection={storyRunAsideSelection} state={store} stage={stage} send={channel.send}/>
    </OwnerContext.Provider></RuntimeContext.Provider>);
  });
}
let currentTheme:Theme|undefined;
const style=document.createElement('style');
document.head.append(style);
function applyTheme(theme?:Theme){
  const el=document.documentElement;
  if(currentTheme){
    el.classList.remove('theme-'+currentTheme.mode);
    for(const key of Object.keys(currentTheme.colors))el.style.removeProperty('--'+key);
  }
  currentTheme=theme;
  style.textContent=theme?theme.frame+'\n'+(theme.reading??''):'';
  el.style.colorScheme=theme?.mode??'';
  if(!theme){delete el.dataset.theme;delete el.dataset.themeId;return;}
  el.dataset.theme=theme.mode;
  el.dataset.themeId=theme.id;
  el.classList.add('theme-'+theme.mode);
  for(const [key,value] of Object.entries(theme.colors))el.style.setProperty('--'+key,value);
}
function componentError(phase:'compile'|'render',error:unknown){
  const detail=error instanceof Error?error.message:typeof error==='string'?error:'COMPONENT_ERROR';
  channel.send({type:'component.error',phase,detail:detail.slice(0,4096)});
}
async function start(boot:Boot){
  await applyLocale(boot.locale);
  document.documentElement.dataset.surface=boot.kind;
  document.documentElement.dataset.layout=boot.layout;
  applyTheme(boot.theme);
  const store=app=state(boot,channel);
  if(boot.kind==='session'){
    window.addEventListener('keydown',event=>{
      if(event.key==='Escape'&&!event.defaultPrevented&&!event.isComposing&&!document.querySelector('dialog[open]'))
        channel.send({type:'stage.escape'});
    },{signal:life.signal});
    layouts=boot.layouts;
    storyAfterSelection=boot.storyAfterSelection??'';
    storyRunAsideSelection=boot.storyRunAsideSelection??'';
    await render(boot.stage,store);
  }else {
    if(boot.layout==='autoHeight'){
      const content=document.getElementById('root')!;
      const size=new ResizeObserver(()=>channel.send({type:'content.height',height:content.getBoundingClientRect().height}));
      size.observe(content);
      life.signal.addEventListener('abort',()=>size.disconnect(),{once:true});
    }
    const source=boot.files.find(file=>file.id===boot.entry);
    if(!source)throw Error('COMPONENT_NOT_FOUND');
    const loaded=await load.load(source,boot.catalog??boot.files,life.signal).finally(load.clear);
    life.signal.throwIfAborted();
    flushSync(()=>root.render(<RuntimeContext.Provider value={store.runtime}>
      <Boundary failed={error=>componentError('render',error)}><Bound loaded={loaded}/></Boundary>
    </RuntimeContext.Provider>));
  }
  channel.send({type:'connected'});
}
async function receive(msg:FrameReply){
  if(msg.type==='init'){
    const boot=msg.data as Boot;
    starting??=start(boot).catch(error=>{
      if(boot.kind!=='session')componentError('compile',error);
      else {console.error(error);root.render(<p role="alert">无法加载组件</p>);}
    });
    return;
  }
  await starting;
  if(!app||life.signal.aborted)return;
  if(msg.type==='surface'){
    await applyLocale(msg.locale);
    if(life.signal.aborted)return;
    applyTheme(msg.theme);
    app.setLocale(msg.locale);
  }
  if(msg.type==='ui.locate'||msg.type==='ui.retry'||msg.type==='ui.story.restore')controls.receive(msg);
  if(msg.type==='notification')app.notify({provider:msg.provider,event:msg.event,data:msg.data});
  if(msg.type==='disconnected'){
    app.disconnect();
    life.abort();
    root.unmount();
  }
  if(msg.type==='stage'&&msg.data.view.sessionId===app.runtime.read().view?.sessionId)
    void render(msg.data,app).catch(app.runtime.report);
}

function Actions({run,store}:{run:RunView;store:State}){
  const {status,latestRunId}=useLive();
  const busy=useSyncExternalStore(store.changes,()=>store.submit.read().busy);
  const latest=latestRunId===run.id;
  const eligible=latest&&run.messages.some(m=>m.role==='user');
  const [panel,open]=useState<TurnPanel|null>(null);
  const disabled=busy||status!=='idle';
  const stale=(panel?.kind==='delete'||panel?.kind==='regenerate')&&
    (disabled||!eligible||run.finishedAt===null||panel.runId!==run.id);
  useEffect(()=>{if(stale)open(null);},[stale]);
  if(run.finishedAt===null)return null;
  return <><TurnActions run={run} latest={latest} open={open} disabled={disabled}
    {...eligible&&{regenerate:()=>void store.submit.regenerate(run),deleteTurn:()=>void store.submit.deleteTurn(run)}}/>{panel&&!stale&&<TurnDialog panel={panel} close={()=>open(null)}/>}</>;
}
