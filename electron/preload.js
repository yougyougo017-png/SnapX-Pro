'use strict';

const { contextBridge, ipcRenderer } = require('electron');

function on(channel, callback) {
  const listener = (_event, ...args) => callback(...args);
  ipcRenderer.on(channel, listener);
  return () => ipcRenderer.removeListener(channel, listener);
}

contextBridge.exposeInMainWorld('snapx', {
  platform: process.platform,
  versions: {
    electron: process.versions.electron,
    chrome: process.versions.chrome,
    node: process.versions.node
  },
  app: {
    info: () => ipcRenderer.invoke('app:info'),
    openExternal: (url) => ipcRenderer.invoke('shell:open-external', url),
    showItemInFolder: (target) => ipcRenderer.invoke('shell:show-item', target),
    openPath: (target) => ipcRenderer.invoke('shell:open-path', target),
    notify: (payload) => ipcRenderer.invoke('notification:show', payload),
    screenPermission: () => ipcRenderer.invoke('screen:permission'),
    openScreenPermission: () => ipcRenderer.invoke('screen:open-permission')
  },
  window: {
    minimize: () => ipcRenderer.invoke('window:minimize'),
    maximize: () => ipcRenderer.invoke('window:maximize'),
    close: () => ipcRenderer.invoke('window:close'),
    isMaximized: () => ipcRenderer.invoke('window:is-maximized'),
    onMaximized: (callback) => on('window:maximized', callback)
  },
  pin: {
    create: (payload) => ipcRenderer.invoke('pin:create', payload)
  },
  capture: {
    displays: () => ipcRenderer.invoke('display:list'),
    sources: (types) => ipcRenderer.invoke('capture:sources', types),
    preview: () => ipcRenderer.invoke('capture:preview'),
    region: (mode) => ipcRenderer.invoke('capture:region', mode),
    full: (displayId) => ipcRenderer.invoke('capture:full', displayId),
    all: () => ipcRenderer.invoke('capture:all'),
    source: (sourceId, options) => ipcRenderer.invoke('capture:source', sourceId, options)
  },
  scroll: {
    start: (payload) => ipcRenderer.invoke('scroll:start', payload)
  },
  gallery: {
    list: () => ipcRenderer.invoke('gallery:list'),
    add: (payload) => ipcRenderer.invoke('gallery:add', payload),
    remove: (id) => ipcRenderer.invoke('gallery:remove', id),
    update: (id, patch) => ipcRenderer.invoke('gallery:update', id, patch),
    export: (id) => ipcRenderer.invoke('gallery:export', id),
    versions: (id) => ipcRenderer.invoke('gallery:versions', id),
    commitVersion: (id, payload) => ipcRenderer.invoke('gallery:commit-version', id, payload),
    restoreVersion: (id, versionId) => ipcRenderer.invoke('gallery:restore-version', id, versionId),
    revealVersion: (id, versionId) => ipcRenderer.invoke('gallery:reveal-version', id, versionId),
    batchUpdate: (ids, patch) => ipcRenderer.invoke('gallery:batch-update', ids, patch),
    batchTag: (ids, payload) => ipcRenderer.invoke('gallery:batch-tag', ids, payload),
    batchRemove: (ids) => ipcRenderer.invoke('gallery:batch-remove', ids),
    batchExport: (ids) => ipcRenderer.invoke('gallery:batch-export', ids),
    reveal: (id) => ipcRenderer.invoke('gallery:reveal', id),
    clear: () => ipcRenderer.invoke('gallery:clear'),
    stats: () => ipcRenderer.invoke('gallery:stats')
  },
  clipboard: {
    image: (dataUrl) => ipcRenderer.invoke('clipboard:image', dataUrl),
    text: (text) => ipcRenderer.invoke('clipboard:text', text),
    secret: (text) => ipcRenderer.invoke('clipboard:secret', text)
  },
  vault: {
    status: () => ipcRenderer.invoke('vault:status'),
    create: (password, options) => ipcRenderer.invoke('vault:create', password, options),
    unlock: (password, options) => ipcRenderer.invoke('vault:unlock', password, options),
    lock: () => ipcRenderer.invoke('vault:lock'),
    setRemember: (enabled) => ipcRenderer.invoke('vault:set-remember', enabled),
    touch: () => ipcRenderer.invoke('vault:touch'),
    list: () => ipcRenderer.invoke('vault:list'),
    save: (payload) => ipcRenderer.invoke('vault:save', payload),
    remove: (id) => ipcRenderer.invoke('vault:delete', id),
    markUsed: (id) => ipcRenderer.invoke('vault:mark-used', id),
    changePassword: (currentPassword, nextPassword) => ipcRenderer.invoke('vault:change-password', currentPassword, nextPassword),
    reset: (confirmation) => ipcRenderer.invoke('vault:reset', confirmation),
    reveal: () => ipcRenderer.invoke('vault:reveal'),
    onLocked: (callback) => on('vault:locked', callback)
  },
  files: {
    roots: () => ipcRenderer.invoke('files:roots'),
    pick: () => ipcRenderer.invoke('files:pick'),
    forget: (rootId) => ipcRenderer.invoke('files:forget', rootId),
    list: (rootId, relativePath) => ipcRenderer.invoke('files:list', rootId, relativePath),
    open: (rootId, relativePath) => ipcRenderer.invoke('files:open', rootId, relativePath),
    reveal: (rootId, relativePath) => ipcRenderer.invoke('files:reveal', rootId, relativePath),
    trash: (rootId, relativePath) => ipcRenderer.invoke('files:trash', rootId, relativePath),
    rename: (rootId, relativePath, nextName) => ipcRenderer.invoke('files:rename', rootId, relativePath, nextName),
    mkdir: (rootId, relativePath, folderName) => ipcRenderer.invoke('files:mkdir', rootId, relativePath, folderName)
  },
  share: {
    discord: (payload) => ipcRenderer.invoke('share:discord', payload),
    imgur: (payload) => ipcRenderer.invoke('share:imgur', payload)
  },
  ai: {
    analyze: (payload) => ipcRenderer.invoke('ai:analyze', payload),
    test: (payload) => ipcRenderer.invoke('ai:test', payload)
  },
  tools: {
    open: (mode) => ipcRenderer.invoke('tools:open', mode),
    qr: (payload) => ipcRenderer.invoke('qr:generate', payload)
  },
  recordings: {
    setSource: (displayId) => ipcRenderer.invoke('recording:set-source', displayId),
    displayInfo: () => ipcRenderer.invoke('recording:display-info'),
    inputStart: () => ipcRenderer.invoke('recording:input-start'),
    inputStop: () => ipcRenderer.invoke('recording:input-stop'),
    onInput: (callback) => on('recording:input', callback),
    save: (payload) => ipcRenderer.invoke('recording:save', payload),
    saveClip: (payload) => ipcRenderer.invoke('recording:save-clip', payload),
    startFile: (payload) => ipcRenderer.invoke('recording:start-file', payload),
    appendChunk: (sessionId, bytes) => ipcRenderer.invoke('recording:append-chunk', sessionId, bytes),
    finishFile: (sessionId, payload) => ipcRenderer.invoke('recording:finish-file', sessionId, payload),
    abortFile: (sessionId) => ipcRenderer.invoke('recording:abort-file', sessionId),
    diskSpace: () => ipcRenderer.invoke('recording:disk-space'),
    setAwake: (active) => ipcRenderer.invoke('recording:set-awake', active),
    setClipActive: (active) => ipcRenderer.invoke('recording:set-clip-active', active),
    setAutoActive: (active) => ipcRenderer.invoke('recording:set-auto-active', active),
    onClipRequest: (callback) => on('recording:clip-request', callback),
    onAutoMark: (callback) => on('autoclip:mark-request', callback)
  },
  autoclip: {
    list: () => ipcRenderer.invoke('autoclip:list'),
    save: (payload) => ipcRenderer.invoke('autoclip:save', payload),
    update: (id, patch) => ipcRenderer.invoke('autoclip:update', id, patch),
    remove: (id) => ipcRenderer.invoke('autoclip:remove', id),
    reveal: (id) => ipcRenderer.invoke('autoclip:reveal', id)
  },
  updates: {
    status: () => ipcRenderer.invoke('update:status'),
    check: () => ipcRenderer.invoke('update:check'),
    download: () => ipcRenderer.invoke('update:download'),
    install: () => ipcRenderer.invoke('update:install'),
    onStatus: (callback) => on('update:status', callback)
  },
  settings: {
    get: () => ipcRenderer.invoke('settings:get'),
    update: (patch) => ipcRenderer.invoke('settings:update', patch),
    setSecret: (name, value) => ipcRenderer.invoke('settings:set-secret', name, value),
    secretStatus: () => ipcRenderer.invoke('settings:secret-status')
  },
  dialog: {
    openImage: () => ipcRenderer.invoke('dialog:open-image')
  },
  toolbar: {
    setVisible: (visible) => ipcRenderer.invoke('toolbar:set-visible', visible)
  },
  events: {
    onShortcutCapture: (callback) => on('shortcut:capture', callback),
    onToolbarAction: (callback) => on('toolbar:action', callback),
    onNavigate: (callback) => on('navigate', callback),
    onScrollCompleted: (callback) => on('scroll:completed', callback),
    onSettingsChanged: (callback) => on('settings:changed', callback)
  }
});
