const {contextBridge, ipcRenderer} = require('electron');
if (process.isMainFrame && location.origin === 'http://127.0.0.1:45860') {
  if (['/', '/index.html'].includes(location.pathname)) {
    contextBridge.exposeInMainWorld('SRDesktopLaunch', {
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
