'use strict';

const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('snapxScroll', {
  onInit: (callback) => ipcRenderer.once('scroll:init', (_event, payload) => callback(payload)),
  frame: () => ipcRenderer.invoke('scroll:frame'),
  save: (payload) => ipcRenderer.invoke('scroll:save', payload),
  cancel: () => ipcRenderer.invoke('scroll:cancel'),
  platform: process.platform
});
