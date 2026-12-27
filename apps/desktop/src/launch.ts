import {app, dialog, session, systemPreferences, WebContentsView, type BrowserWindow} from 'electron';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {managementPage, webOrigin} from './config.ts';
import type {LaunchPhase} from '@sillyrealms/contracts/native';

const files = join(app.isPackaged ? process.resourcesPath : __dirname,'splash');
export const background = readFileSync(join(files,'background.txt'),'utf8');
const page = pathToFileURL(join(files,'index.html')).href;
let language = '';
let route = '';
const allowed = /^#\/(?:settings|(?:worlds|models)(?:\/[\w.-]+)?|sessions\/[\w.-]+|plugins(?:\/[\w.-]+\/[\w.-]+)?|presets(?:\?id=[\w.-]+)?)$/;

function trusted(url:string) {
  return !!url && managementPage(new URL(url));
}

function isolatedView() {
  const isolated = session.fromPartition('sr-launch');
  isolated.setPermissionCheckHandler(()=>false);
  isolated.setPermissionRequestHandler((_wc,_permission,done)=>done(false));
  if (!isolated.listenerCount('will-download')) isolated.on('will-download',event=>event.preventDefault());
  isolated.webRequest.onBeforeRequest((request,done)=>done({cancel:request.url!==page && !request.url.startsWith('data:')}));
  const view = new WebContentsView({webPreferences:{
    session:isolated, preload:join(__dirname,'launch-preload.cjs'), sandbox:true,
    contextIsolation:true, nodeIntegration:false, webSecurity:true,
  }});
  view.setBackgroundColor('#00000000');
  view.webContents.setWindowOpenHandler(()=>({action:'deny'}));
  view.webContents.on('will-frame-navigate',event=>event.preventDefault());
  return view;
}

// The business window owns navigation. The temporary renderer only receives display data.
export function bindLaunch(win:BrowserWindow, restore:boolean, reveal:()=>void) {
  const main = win.webContents;
  let mode = restore ? 'restore' : 'launch';
  let phase:LaunchPhase|'opening'|'ready' = 'opening';
  let seq = 0, attempt = 0;
  let view:WebContentsView|undefined;
  let mounted = false, failed = false, done = false, committed = false;
  let timeout:NodeJS.Timeout|undefined, removal:NodeJS.Timeout|undefined, fallback:NodeJS.Timeout|undefined;
  const reducedMotion = systemPreferences.getAnimationSettings().prefersReducedMotion;
  function send(type='state') {
    if (!mounted || !view || view.webContents.isDestroyed()) return;
    view.webContents.send('sr:state',JSON.stringify({type,protocol:1,id:view.webContents.id,seq:++seq,
      phase,mode,language:language || app.getLocale(),reducedMotion,error:failed?'page':undefined}));
  }
  function resize() {
    if (win.isDestroyed()) return;
    const [width,height] = win.getContentSize();
    view?.setBounds({x:0,y:0,width:width!,height:height!});
  }
  function close() {
    clearTimeout(timeout);
    clearTimeout(removal);
    clearTimeout(fallback);
    win.off('resize',resize);
    if (!view) return;
    const old = view;
    view = undefined;
    mounted = false;
    if (!win.isDestroyed()) win.contentView.removeChildView(old);
    if (!old.webContents.isDestroyed()) old.webContents.close();
  }
  function prompt() {
    const current = attempt;
    void dialog.showMessageBox(win,{message:'页面暂时无法打开',buttons:['重新加载','退出'],cancelId:1})
      .then(({response})=>{
        if (win.isDestroyed() || current!==attempt || !failed) return;
        if (response===0) retry(); else app.quit();
      });
  }
  function fail() {
    if (done || failed || win.isDestroyed()) return;
    failed = true;
    clearTimeout(timeout);
    if (mounted) send(); else prompt();
  }
  function retry() {
    if (!failed || done || win.isDestroyed()) return;
    failed = false;
    close();
    mode = 'restore';
    attach();
    load();
  }
  function attach() {
    done = false;
    const current = view = isolatedView();
    const wc = current.webContents;
    win.contentView.addChildView(current);
    win.on('resize',resize);
    resize();
    wc.ipc.on('sr:launch',(event,value)=>{
      if (view!==current || done || event.senderFrame!==wc.mainFrame || wc.getURL()!==page) return;
      if (value==='mounted' && !mounted) {
        mounted = true;
        clearTimeout(fallback);
        send();
      } else if (value==='retry' && mounted) retry();
    });
    function staticMark() {
      if (view!==current || done || wc.isDestroyed()) return;
      const showPrompt = failed && mounted;
      mounted = false;
      clearTimeout(fallback);
      const image = readFileSync(join(files,'logo.png')).toString('base64');
      const html = `<body style="background:${background};display:grid;place-items:center"><img width="96" src="data:image/png;base64,${image}">`;
      void wc.loadURL('data:text/html,'+encodeURIComponent(html)).catch(()=>{});
      if (showPrompt) prompt();
    }
    fallback = setTimeout(staticMark,3000);
    wc.once('render-process-gone',staticMark);
    void wc.loadURL(page).catch(staticMark);
  }
  function load() {
    const current = ++attempt;
    phase = 'ready';
    committed = false;
    send();
    timeout = setTimeout(fail,15000);
    void win.loadURL(webOrigin+'/'+route).catch(()=>{
      if (current===attempt) fail();
    });
  }
  main.on('before-input-event',event=>{if (view) event.preventDefault();});
  main.on('did-navigate',(_event,url)=>{committed=trusted(url);});
  main.on('did-navigate-in-page',(_event,url,top)=>{
    if (!top || !trusted(url)) return;
    const raw = new URL(url).hash;
    const hash = raw.startsWith('#/presets?') ? raw : raw.split('?')[0]!;
    route = hash.length<=512 && allowed.test(hash) ? hash : '';
  });
  main.ipc.on('sr:ui-visible',(event,locale)=>{
    const frame = event.senderFrame;
    if (phase!=='ready' || !committed || done || failed || !frame || frame!==main.mainFrame || !trusted(frame.url)) return;
    if (locale==='zh-CN'||locale==='ja'||locale==='en') language=locale;
    done = true;
    clearTimeout(timeout);
    reveal();
    send('dismiss');
    removal = setTimeout(()=>{
      close();
      if (win.isFocused()&&!main.isDestroyed()) main.focus();
    },mounted&&!reducedMotion?185:0);
  });
  main.on('render-process-gone',()=>{
    if (win.isDestroyed() || phase!=='ready') return;
    if (done) {
      close();
      mode='restore';
      attach();
    }
    fail();
  });
  win.once('closed',close);
  attach();
  return {load,progress(next:LaunchPhase){if (phase!=='ready') {phase=next;send();}}};
}
