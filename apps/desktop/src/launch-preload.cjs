const {contextBridge, ipcRenderer} = require('electron');
if (process.isMainFrame && location.protocol === 'file:') {
  contextBridge.exposeInMainWorld('SRLaunchPort', {
    postMessage(value) {
      if (['mounted','introComplete','dismissComplete','retry'].includes(value)) ipcRenderer.send('sr:launch', value);
    },
    subscribe(callback) {
      ipcRenderer.on('sr:state', (_event, message) => callback(message));
    },
  });
}
