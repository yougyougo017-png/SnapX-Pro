'use strict';

const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('snapxPin', {
  close: () => ipcRenderer.invoke('pin:close'),
  copy: () => ipcRenderer.invoke('pin:copy'),
  save: () => ipcRenderer.invoke('pin:save')
});
