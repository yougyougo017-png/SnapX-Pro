'use strict';

const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('snapxOverlay', {
  onInit: (callback) => {
    const listener = (_event, payload) => callback(payload);
    ipcRenderer.once('overlay:init', listener);
  },
  onNudge: (callback) => {
    ipcRenderer.on('overlay:nudge', () => callback());
  },
  onGlobalKey: (callback) => {
    ipcRenderer.on('overlay:global-key', (_event, key) => callback(key));
  },
  confirm: (payload) => ipcRenderer.send('overlay:selection', payload),
  toolResult: (payload) => ipcRenderer.send('overlay:selection', payload),
  cancel: () => ipcRenderer.send('overlay:cancel')
});
