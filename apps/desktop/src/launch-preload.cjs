const {contextBridge, ipcRenderer} = require('electron');
if (process.isMainFrame && location.protocol === 'file:') {
  contextBridge.exposeInMainWorld('SRLaunchPort', {
    postMessage(value) {
      if (value === 'mounted' || value === 'retry') ipcRenderer.send('sr:launch', value);
    },
    subscribe(callback) {
      ipcRenderer.on('sr:state', (_event, message) => callback(message));
    },
  });
}
