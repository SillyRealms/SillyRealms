const {contextBridge, ipcRenderer} = require('electron');
if (process.isMainFrame && location.origin === 'http://127.0.0.1:45860') {
  if (['/', '/index.html'].includes(location.pathname)) {
    ipcRenderer.on('sr:fullscreen',(_event,full)=>{
      document.documentElement.toggleAttribute('data-sr-fullscreen',full);
    });
    if (process.platform==='win32') window.addEventListener('DOMContentLoaded',()=>{
      const root=document.documentElement;
      const sync=()=>ipcRenderer.send('sr:window-theme',root.dataset.theme);
      new MutationObserver(sync).observe(root,{attributes:true,attributeFilter:['data-theme']});
      sync();
    },{once:true});
    contextBridge.exposeInMainWorld('SRDesktopLaunch', {
      platform:process.platform==='darwin'?'mac':'windows',
      visible: language => ipcRenderer.send('sr:ui-visible', language),
    });
  }
  contextBridge.exposeInMainWorld('SRDesktopSpeech', {
    postMessage: message => ipcRenderer.send('sr:dictation',message),
    listen(callback) {
      const handler = (_event,message) => callback(message);
      ipcRenderer.on('sr:dictation-result',handler);
      return () => ipcRenderer.removeListener('sr:dictation-result',handler);
    },
  });
}
