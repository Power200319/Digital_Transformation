const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('mlcis', {
  call: (request) => ipcRenderer.invoke('schedule:call', request),
  pickDb: (mode) => ipcRenderer.invoke('dialog:pickDb', mode),
  pickTemplate: () => ipcRenderer.invoke('dialog:pickTemplate'),
  pickExport: () => ipcRenderer.invoke('dialog:pickExport'),
  getDefaults: () => ipcRenderer.invoke('app:defaults')
});
