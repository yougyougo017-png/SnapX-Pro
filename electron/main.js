'use strict';

const {
  app,
  BrowserWindow,
  ipcMain,
  desktopCapturer,
  screen,
  clipboard,
  nativeImage,
  dialog,
  shell,
  globalShortcut,
  protocol,
  net,
  Tray,
  Menu,
  safeStorage,
  session,
  systemPreferences,
  powerSaveBlocker,
  Notification
} = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const fsp = fs.promises;
const crypto = require('node:crypto');
const { Readable } = require('node:stream');
const { pathToFileURL } = require('node:url');
const QRCode = require('qrcode');

let uIOhook = null;
let UiohookKey = null;
try {
  ({ uIOhook, UiohookKey } = require('uiohook-napi'));
} catch (error) {
  console.warn('[SnapX] Global input capture is unavailable:', error.message);
}

let autoUpdater = null;
try {
  ({ autoUpdater } = require('electron-updater'));
} catch (error) {
  console.warn('[SnapX] Auto-updater is unavailable:', error.message);
}

const isMac = process.platform === 'darwin';
const isWin = process.platform === 'win32';
const isDev = process.argv.includes('--dev');
const isPortable = Boolean(process.env.PORTABLE_EXECUTABLE_DIR || process.env.PORTABLE_EXECUTABLE_FILE);
const RELEASES_URL = 'https://github.com/yougyougo017-png/SnapX-Pro/releases';
const devUpdateConfigPath = path.join(__dirname, '..', 'dev-app-update.yml');
const devUpdatesAvailable = !app.isPackaged && fs.existsSync(devUpdateConfigPath);

app.setName('SnapX Pro');
if (isWin) app.setAppUserModelId('com.snapxlabs.pro');

protocol.registerSchemesAsPrivileged([
  {
    scheme: 'snapx',
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true,
      stream: true,
      corsEnabled: true
    }
  }
]);

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
  process.exit(0);
}

let mainWindow = null;
let overlayWindow = null;
let toolbarWindow = null;
let scrollWindow = null;
let scrollSession = null;
let tray = null;
let quitting = false;
const pinWindows = new Map();
let pinCascade = 0;

let galleryDir = '';
let recordingsDir = '';
let galleryFile = '';
let autoclipFile = '';
let autoclipThumbsDir = '';
let settingsFile = '';
let secretsFile = '';
let vaultFile = '';
let vaultRememberFile = '';
let settings = {};
let secrets = {};
let gallery = { items: [] };
let autoclips = { items: [] };
let overlaySession = null;
let recordingDisplayId = null;
let clipBufferActive = false;
let autoClipActive = false;
const activeRecordingSessions = new Map();
let recordingPowerBlockerId = null;
let inputHookActive = false;
let inputHookStarted = false;
let inputHookListenersReady = false;
let inputHookKeyLabels = null;

const VAULT_VERSION = 1;
const VAULT_AAD = Buffer.from('SnapX-Pro-Vault-v1');
const VAULT_AUTO_LOCK_MS = 5 * 60 * 1000;
const VAULT_MAX_ENTRIES = 2000;
const VAULT_CATEGORIES = new Set(['login', 'email', 'bank', 'gaming', 'social', 'work', 'other']);
const VAULT_SCRYPT = { N: 32768, r: 8, p: 1, maxmem: 128 * 1024 * 1024 };
const vaultState = {
  key: null,
  data: null,
  salt: null,
  remembered: false,
  timer: null,
  failures: 0,
  blockedUntil: 0
};
const pickedFileRoots = new Map();

const FILE_IMAGE_EXTENSIONS = new Set(['.png', '.jpg', '.jpeg', '.webp', '.gif', '.avif', '.bmp', '.svg', '.ico']);
const FILE_VIDEO_EXTENSIONS = new Set(['.mp4', '.webm', '.mov', '.m4v', '.mkv', '.avi', '.wmv']);
const FILE_AUDIO_EXTENSIONS = new Set(['.mp3', '.wav', '.ogg', '.m4a', '.aac', '.flac', '.opus']);
const FILE_CODE_EXTENSIONS = new Set(['.js', '.mjs', '.cjs', '.ts', '.tsx', '.jsx', '.json', '.html', '.css', '.scss', '.py', '.rb', '.go', '.rs', '.java', '.cs', '.cpp', '.c', '.h', '.sh', '.ps1', '.yml', '.yaml', '.toml']);
const FILE_ARCHIVE_EXTENSIONS = new Set(['.zip', '.rar', '.7z', '.tar', '.gz', '.bz2', '.xz']);
const FILE_DOCUMENT_EXTENSIONS = new Set(['.pdf', '.doc', '.docx', '.xls', '.xlsx', '.ppt', '.pptx', '.txt', '.md', '.rtf', '.csv']);
const FILE_MIME_TYPES = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.avif': 'image/avif',
  '.bmp': 'image/bmp',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
  '.mov': 'video/quicktime',
  '.m4v': 'video/x-m4v',
  '.mkv': 'video/x-matroska',
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
  '.ogg': 'audio/ogg',
  '.m4a': 'audio/mp4',
  '.aac': 'audio/aac',
  '.flac': 'audio/flac',
  '.pdf': 'application/pdf',
  '.json': 'application/json',
  '.txt': 'text/plain; charset=utf-8',
  '.md': 'text/markdown; charset=utf-8',
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8'
};

const updateState = {
  status: 'idle',
  version: null,
  releaseName: null,
  releaseDate: null,
  progress: 0,
  transferred: 0,
  total: 0,
  bytesPerSecond: 0,
  message: null,
  lastChecked: null
};
let updateCheckTimer = null;
let updateStartupTimer = null;
let updaterConfigured = false;
let sensitiveClipboardTimer = null;

const DEFAULT_SETTINGS = {
  version: 1,
  theme: 'royal',
  capture: {
    mode: 'region',
    delay: 0,
    displayId: null,
    includeCursor: true,
    copyAfterCapture: true,
    openEditor: false,
    sound: true,
    format: 'png',
    quality: 95
  },
  behavior: {
    launchAtLogin: false,
    minimizeToTray: true,
    closeToTray: false,
    autoSave: true,
    notify: true
  },
  ui: {
    reduceMotion: false,
    acrylic: true,
    cornerRadius: 22,
    density: 'comfortable'
  },
  shortcuts: {
    region: 'CommandOrControl+Shift+1',
    full: 'CommandOrControl+Shift+2',
    window: 'CommandOrControl+Shift+3',
    toolbar: 'CommandOrControl+Shift+4',
    clip10: 'CommandOrControl+Shift+5',
    clip30: 'CommandOrControl+Shift+6',
    autoMark: 'CommandOrControl+Shift+7'
  },
  autoclip: {
    bufferSeconds: 60,
    preRollSeconds: 15,
    postRollSeconds: 15,
    sensitivity: 'balanced',
    detectAudio: true,
    detectLoud: true,
    autoSave: true,
    game: ''
  },
  ai: {
    provider: 'openai',
    model: 'gpt-4o-mini',
    localBaseUrl: 'http://127.0.0.1:11434/v1',
    localModel: 'llava'
  },
  updates: {
    autoCheck: true,
    autoDownload: false
  },
  integrations: {
    cloudSync: false
  },
  vault: {
    rememberDevice: true
  },
  floatingToolbar: false,
  samplesHidden: false,
  onboardingDone: true
};

const SECRET_KEYS = new Set(['openaiKey', 'discordWebhook', 'imgurClientId']);

function deepMerge(base, extra) {
  if (!extra || typeof extra !== 'object' || Array.isArray(extra)) return base;
  const out = Array.isArray(base) ? base.slice() : { ...base };
  for (const [key, value] of Object.entries(extra)) {
    if (value && typeof value === 'object' && !Array.isArray(value) && base && typeof base[key] === 'object' && !Array.isArray(base[key])) {
      out[key] = deepMerge(base[key], value);
    } else {
      out[key] = value;
    }
  }
  return out;
}

function readJsonSync(file, fallback) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return fallback;
  }
}

const writeQueues = new Map();
let writeJsonCounter = 0;

function writeJson(file, value) {
  // Serialize writes per file. Concurrent updates previously shared one .tmp
  // file, so the second rename could fail with ENOENT or save out of order.
  const previous = writeQueues.get(file) || Promise.resolve();
  const next = previous.catch(() => {}).then(async () => {
    await fsp.mkdir(path.dirname(file), { recursive: true });
    const tmp = `${file}.${process.pid}.${++writeJsonCounter}.tmp`;
    await fsp.writeFile(tmp, JSON.stringify(value, null, 2), 'utf8');
    await fsp.rename(tmp, file);
  }).finally(() => {
    if (writeQueues.get(file) === next) writeQueues.delete(file);
  });
  writeQueues.set(file, next);
  return next;
}

function ensureDirectories() {
  const pictures = app.getPath('pictures');
  galleryDir = path.join(pictures, 'SnapX Pro');
  recordingsDir = path.join(app.getPath('videos'), 'SnapX Pro');
  const userData = app.getPath('userData');
  galleryFile = path.join(userData, 'gallery.json');
  autoclipFile = path.join(userData, 'autoclip.json');
  autoclipThumbsDir = path.join(userData, 'autoclip-thumbs');
  settingsFile = path.join(userData, 'settings.json');
  secretsFile = path.join(userData, 'secrets.json');
  vaultFile = path.join(userData, 'vault.json');
  vaultRememberFile = path.join(userData, 'vault-remember.json');
  fs.mkdirSync(galleryDir, { recursive: true });
  fs.mkdirSync(recordingsDir, { recursive: true });
  fs.mkdirSync(autoclipThumbsDir, { recursive: true });
  fs.mkdirSync(userData, { recursive: true });
}

function loadState() {
  settings = deepMerge(DEFAULT_SETTINGS, readJsonSync(settingsFile, {}));
  secrets = readJsonSync(secretsFile, {});
  const rawGallery = readJsonSync(galleryFile, { items: [] });
  gallery = { items: Array.isArray(rawGallery.items) ? rawGallery.items : [] };
  gallery.items = gallery.items.filter((item) => item && item.fileName && fs.existsSync(path.join(galleryDir, item.fileName)));
  const rawAutoClips = readJsonSync(autoclipFile, { items: [] });
  autoclips = { items: Array.isArray(rawAutoClips.items) ? rawAutoClips.items : [] };
  autoclips.items = autoclips.items.filter((item) => item && item.fileName && fs.existsSync(path.join(recordingsDir, item.fileName)));
}

function publicSettings() {
  return {
    ...settings,
    secrets: {
      openaiKey: Boolean(secrets.openaiKey),
      discordWebhook: Boolean(secrets.discordWebhook),
      imgurClientId: Boolean(secrets.imgurClientId)
    }
  };
}

function updateSupport() {
  if (isMac) {
    return {
      supported: false,
      message: 'This macOS build is not signed, so macOS will not install updates silently. Download the latest DMG from GitHub Releases.'
    };
  }
  if (isPortable) {
    return {
      supported: false,
      message: 'Portable builds do not auto-update. Download the latest portable build from GitHub Releases.'
    };
  }
  return { supported: true, message: null };
}

function updateCanCheck() {
  return Boolean(autoUpdater)
    && updateSupport().supported
    && (app.isPackaged || (isDev && devUpdatesAvailable));
}

function updateSnapshot() {
  return {
    ...updateState,
    currentVersion: app.getVersion(),
    canCheck: updateCanCheck(),
    isPackaged: app.isPackaged,
    isDev,
    isPortable,
    platform: process.platform,
    arch: process.arch,
    releasesUrl: RELEASES_URL,
    supportMessage: updateSupport().message,
    autoCheck: settings.updates?.autoCheck !== false,
    autoDownload: Boolean(settings.updates?.autoDownload)
  };
}

function broadcastUpdate(patch = {}) {
  Object.assign(updateState, patch);
  const snapshot = updateSnapshot();
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('update:status', snapshot);
  }
  return snapshot;
}

function friendlyUpdateError(error) {
  const message = String(error?.message || error || 'Update check failed.');
  if (/latest(-mac)?\.yml|app-update\.yml|404|not found/i.test(message)) {
    return 'No update metadata was found for this build yet.';
  }
  if (/net::|ENOTFOUND|ECONN|ETIMEDOUT|network/i.test(message)) {
    return 'Could not reach GitHub Releases. Check your connection and try again.';
  }
  if (isMac && /sign|signature|code sign/i.test(message)) {
    return 'macOS auto-updates require a signed build.';
  }
  return message.replace(/\s+/g, ' ').slice(0, 240);
}

function notifyUpdate(title, body) {
  if (!settings.behavior?.notify) return;
  if (mainWindow && !mainWindow.isDestroyed() && mainWindow.isFocused()) return;
  if (!Notification.isSupported()) return;
  try {
    const notification = new Notification({ title, body });
    notification.on('click', () => {
      showMainWindow();
      if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('navigate', 'settings:about');
    });
    notification.show();
  } catch {
    /* ignore */
  }
}

function applyUpdateSettings() {
  if (autoUpdater) autoUpdater.autoDownload = Boolean(settings.updates?.autoDownload);
  scheduleUpdateChecks();
}

function scheduleUpdateChecks() {
  if (updateCheckTimer) clearInterval(updateCheckTimer);
  updateCheckTimer = null;
  if (updateStartupTimer) clearTimeout(updateStartupTimer);
  updateStartupTimer = null;
  if (!autoUpdater || !updateCanCheck() || settings.updates?.autoCheck === false) return;
  updateStartupTimer = setTimeout(() => {
    checkForUpdates(false).catch(() => {});
  }, 9000);
  updateCheckTimer = setInterval(() => {
    checkForUpdates(false).catch(() => {});
  }, 6 * 60 * 60 * 1000);
  updateCheckTimer.unref?.();
}

async function checkForUpdates(manual = false) {
  if (!autoUpdater) {
    return broadcastUpdate({ status: 'disabled', message: 'The updater is not available in this build.' });
  }
  const support = updateSupport();
  if (!support.supported) {
    return broadcastUpdate({ status: 'disabled', message: support.message });
  }
  if (!updateCanCheck()) {
    return broadcastUpdate({ status: 'disabled', message: 'Auto-updates are available in packaged builds. Use a tagged release to test.' });
  }
  if (updateState.status === 'checking' || updateState.status === 'downloading') {
    return updateSnapshot();
  }
  broadcastUpdate({ status: 'checking', message: manual ? 'Checking GitHub Releases…' : null });
  try {
    await autoUpdater.checkForUpdates();
  } catch (error) {
    broadcastUpdate({
      status: 'error',
      message: friendlyUpdateError(error),
      lastChecked: new Date().toISOString()
    });
  }
  return updateSnapshot();
}

async function downloadUpdate() {
  if (!autoUpdater) {
    return broadcastUpdate({ status: 'disabled', message: 'The updater is not available in this build.' });
  }
  const support = updateSupport();
  if (!support.supported) {
    return broadcastUpdate({ status: 'disabled', message: support.message });
  }
  if (updateState.status === 'downloading') return updateSnapshot();
  if (!updateState.version) {
    return broadcastUpdate({ status: 'error', message: 'Check for an update before downloading.' });
  }
  broadcastUpdate({ status: 'downloading', progress: 0, message: null });
  try {
    await autoUpdater.downloadUpdate();
  } catch (error) {
    broadcastUpdate({ status: 'error', message: friendlyUpdateError(error) });
  }
  return updateSnapshot();
}

function installUpdate() {
  if (!autoUpdater || !updateSupport().supported || updateState.status !== 'downloaded') return false;
  quitting = true;
  setImmediate(() => {
    try {
      autoUpdater.quitAndInstall(true, true);
    } catch (error) {
      quitting = false;
      broadcastUpdate({ status: 'error', message: friendlyUpdateError(error) });
    }
  });
  return true;
}

function setupAutoUpdater() {
  if (!autoUpdater || updaterConfigured) return;
  updaterConfigured = true;
  autoUpdater.logger = null;
  autoUpdater.autoDownload = Boolean(settings.updates?.autoDownload);
  autoUpdater.autoInstallOnAppQuit = true;
  autoUpdater.allowPrerelease = false;
  autoUpdater.allowDowngrade = false;
  if (isDev && devUpdatesAvailable) autoUpdater.forceDevUpdateConfig = true;

  autoUpdater.on('checking-for-update', () => {
    broadcastUpdate({ status: 'checking', message: 'Checking GitHub Releases…' });
  });
  autoUpdater.on('update-available', (info = {}) => {
    broadcastUpdate({
      status: 'available',
      version: info.version || null,
      releaseName: info.releaseName || null,
      releaseDate: info.releaseDate || null,
      progress: 0,
      message: null,
      lastChecked: new Date().toISOString()
    });
    notifyUpdate('SnapX Pro update available', `Version ${info.version || 'new'} is ready to download.`);
  });
  autoUpdater.on('update-not-available', (info = {}) => {
    broadcastUpdate({
      status: 'not-available',
      version: info.version || app.getVersion(),
      progress: 0,
      message: null,
      lastChecked: new Date().toISOString()
    });
  });
  autoUpdater.on('download-progress', (progress = {}) => {
    broadcastUpdate({
      status: 'downloading',
      progress: Math.max(0, Math.min(100, Math.round(progress.percent || 0))),
      transferred: progress.transferred || 0,
      total: progress.total || 0,
      bytesPerSecond: progress.bytesPerSecond || 0,
      message: null
    });
  });
  autoUpdater.on('update-downloaded', (info = {}) => {
    broadcastUpdate({
      status: 'downloaded',
      version: info.version || updateState.version,
      progress: 100,
      message: null,
      lastChecked: new Date().toISOString()
    });
    notifyUpdate('Update ready to install', `Restart SnapX Pro to finish updating to ${info.version || 'the latest version'}.`);
  });
  autoUpdater.on('error', (error) => {
    broadcastUpdate({
      status: 'error',
      message: friendlyUpdateError(error),
      lastChecked: new Date().toISOString()
    });
  });

  if (settings.updates?.autoCheck !== false && updateCanCheck()) {
    scheduleUpdateChecks();
  }
}

function encryptSecret(value) {
  if (!value) return '';
  try {
    if (safeStorage.isEncryptionAvailable()) {
      return `enc:${safeStorage.encryptString(value).toString('base64')}`;
    }
  } catch {
    /* fall through */
  }
  return `b64:${Buffer.from(value, 'utf8').toString('base64')}`;
}

function decryptSecret(payload) {
  if (!payload) return '';
  try {
    if (payload.startsWith('enc:')) {
      return safeStorage.decryptString(Buffer.from(payload.slice(4), 'base64'));
    }
    if (payload.startsWith('b64:')) {
      return Buffer.from(payload.slice(4), 'base64').toString('utf8');
    }
  } catch {
    return '';
  }
  return '';
}

function getSecret(name) {
  return decryptSecret(secrets[name] || '');
}

async function setSecret(name, value) {
  if (!SECRET_KEYS.has(name)) throw new Error('Unknown secret');
  if (!value) delete secrets[name];
  else secrets[name] = encryptSecret(String(value).trim());
  await writeJson(secretsFile, secrets);
  return true;
}

function getItemUrl(item) {
  return `snapx://capture/${encodeURIComponent(item.fileName)}`;
}

function getThumbUrl(item) {
  return item.thumbName ? `snapx://capture/${encodeURIComponent(item.thumbName)}` : getItemUrl(item);
}

function decorateItem(item) {
  return {
    ...item,
    url: getItemUrl(item),
    thumbnailUrl: getThumbUrl(item)
  };
}

function displayList() {
  const primary = screen.getPrimaryDisplay();
  return screen.getAllDisplays().map((display, index) => ({
    id: display.id,
    label: display.label || `Display ${index + 1}`,
    primary: display.id === primary.id,
    size: display.size,
    bounds: display.bounds,
    scaleFactor: display.scaleFactor,
    rotation: display.rotation
  }));
}

function displayForId(displayId) {
  const displays = screen.getAllDisplays();
  return displays.find((display) => String(display.id) === String(displayId))
    || screen.getDisplayNearestPoint(screen.getCursorScreenPoint())
    || screen.getPrimaryDisplay();
}

function wait(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function showMainWindow() {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.show();
  mainWindow.focus();
}

function hideCaptureWindows() {
  if (mainWindow && !mainWindow.isDestroyed()) mainWindow.hide();
  if (toolbarWindow && !toolbarWindow.isDestroyed() && toolbarWindow.isVisible()) toolbarWindow.hide();
}

function restoreCaptureWindows() {
  if (!quitting && mainWindow && !mainWindow.isDestroyed()) {
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.show();
    mainWindow.focus();
  }
}

let overlayRefocusTimer = null;

function focusCaptureOverlay(notify = false) {
  if (!overlayWindow || overlayWindow.isDestroyed()) return false;
  overlayWindow.setAlwaysOnTop(true, 'screen-saver');
  overlayWindow.moveTop();
  overlayWindow.focus();
  if (notify && !overlayWindow.webContents.isDestroyed()) {
    overlayWindow.webContents.send('overlay:nudge');
  }
  return true;
}

function scheduleOverlayRefocus() {
  if (!overlaySession || !overlayWindow || overlayWindow.isDestroyed()) return;
  clearTimeout(overlayRefocusTimer);
  overlayRefocusTimer = setTimeout(() => {
    if (!overlaySession || !overlayWindow || overlayWindow.isDestroyed() || !overlayWindow.isVisible()) return;
    overlayWindow.setAlwaysOnTop(true, 'screen-saver');
    overlayWindow.moveTop();
    overlayWindow.focus();
  }, 120);
  overlayRefocusTimer.unref?.();
}

let overlayShortcutAccelerators = [];

function registerOverlayShortcuts() {
  unregisterOverlayShortcuts();
  const bindings = { Return: 'Enter', Escape: 'Escape' };
  for (const [accelerator, key] of Object.entries(bindings)) {
    try {
      const registered = globalShortcut.register(accelerator, () => {
        if (!overlaySession || !overlayWindow || overlayWindow.isDestroyed()) return;
        overlayWindow.webContents.send('overlay:global-key', key);
      });
      if (registered) overlayShortcutAccelerators.push(accelerator);
    } catch {
      /* Accelerator is unavailable on this platform. */
    }
  }
}

function unregisterOverlayShortcuts() {
  for (const accelerator of overlayShortcutAccelerators) {
    try {
      globalShortcut.unregister(accelerator);
    } catch {
      /* ignore */
    }
  }
  overlayShortcutAccelerators = [];
}

function createMainWindow() {
  mainWindow = new BrowserWindow({
    width: 1440,
    height: 920,
    minWidth: 1100,
    minHeight: 720,
    show: false,
    frame: false,
    backgroundColor: '#05070d',
    hasShadow: true,
    roundedCorners: true,
    autoHideMenuBar: true,
    title: 'SnapX Pro',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
      spellcheck: false,
      backgroundThrottling: false
    }
  });

  mainWindow.setMenuBarVisibility(false);
  mainWindow.loadFile(path.join(__dirname, '..', 'src', 'index.html'));

  if (isDev) {
    mainWindow.webContents.on('console-message', (_event, level, message, line, sourceId) => {
      console.log(`[renderer:${level}] ${message} (${sourceId}:${line})`);
    });
    mainWindow.webContents.on('did-fail-load', (_event, code, description, url) => {
      console.error(`[SnapX] Failed to load ${url}: ${code} ${description}`);
    });
  }

  mainWindow.once('ready-to-show', () => {
    mainWindow.show();
  });

  mainWindow.on('maximize', () => {
    mainWindow.webContents.send('window:maximized', true);
  });
  mainWindow.on('unmaximize', () => {
    mainWindow.webContents.send('window:maximized', false);
  });

  mainWindow.on('close', (event) => {
    if (!quitting && settings.behavior?.closeToTray) {
      event.preventDefault();
      mainWindow.hide();
      return;
    }
    quitting = true;
  });

  mainWindow.on('closed', () => {
    mainWindow = null;
    clearVaultSession('window-closed', false);
    if (toolbarWindow && !toolbarWindow.isDestroyed()) toolbarWindow.close();
  });

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });

  mainWindow.webContents.on('before-input-event', (event, input) => {
    if (isDev && input.key === 'F12' && input.type === 'keyDown') {
      mainWindow.webContents.toggleDevTools();
      event.preventDefault();
    }
    if (input.type === 'keyDown' && input.key === 'F5') {
      mainWindow.reload();
      event.preventDefault();
    }
  });

  if (settings.floatingToolbar) createToolbarWindow(true);
}

function resolvePinSource(source) {
  let url;
  try {
    url = new URL(String(source || ''));
  } catch {
    return null;
  }
  if (url.protocol !== 'snapx:') return null;
  const name = decodeURIComponent(url.pathname.replace(/^\//, ''));
  if (!name) return null;

  if (url.host === 'capture') {
    const base = path.resolve(galleryDir);
    const target = path.resolve(base, name);
    if (path.dirname(target) !== base || !fs.existsSync(target)) return null;
    return {
      sourceUrl: `snapx://capture/${encodeURIComponent(name)}`,
      filePath: target,
      kind: 'capture'
    };
  }

  if (url.host === 'sample') {
    const base = path.resolve(path.join(__dirname, '..', 'src', 'assets', 'samples'));
    const target = path.resolve(base, name);
    if (!target.startsWith(`${base}${path.sep}`) || !fs.existsSync(target)) return null;
    return {
      sourceUrl: `snapx://sample/${encodeURIComponent(name)}`,
      filePath: target,
      kind: 'sample'
    };
  }

  return null;
}

function createPinWindow({ sourceUrl, filePath, kind, title, width, height }) {
  const display = screen.getDisplayNearestPoint(screen.getCursorScreenPoint());
  const work = display.workArea;
  const padding = 12;
  const maxWidth = Math.max(180, Math.round(work.width * 0.82) - padding * 2);
  const maxHeight = Math.max(140, Math.round(work.height * 0.82) - padding * 2);
  const scale = Math.min(1, maxWidth / width, maxHeight / height);
  const imageWidth = Math.max(80, Math.round(width * scale));
  const imageHeight = Math.max(60, Math.round(height * scale));
  const windowWidth = imageWidth + padding * 2;
  const windowHeight = imageHeight + padding * 2;
  const cascade = (pinCascade++ % 6) * 26;
  const x = Math.round(work.x + (work.width - windowWidth) / 2 + cascade);
  const y = Math.round(work.y + (work.height - windowHeight) / 2 + cascade);

  const win = new BrowserWindow({
    x,
    y,
    width: windowWidth,
    height: windowHeight,
    show: false,
    frame: false,
    transparent: true,
    backgroundColor: '#00000000',
    resizable: false,
    movable: true,
    minimizable: false,
    maximizable: false,
    fullscreenable: false,
    skipTaskbar: true,
    alwaysOnTop: true,
    hasShadow: false,
    roundedCorners: true,
    title: `${title} · SnapX Pro`,
    webPreferences: {
      preload: path.join(__dirname, 'pin-preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
      spellcheck: false
    }
  });

  const webContentsId = win.webContents.id;
  pinWindows.set(webContentsId, { win, filePath, kind, title });
  win.setMenuBarVisibility(false);
  win.setAlwaysOnTop(true, 'floating');
  win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  win.loadFile(path.join(__dirname, '..', 'src', 'pin.html'), {
    query: {
      src: sourceUrl,
      kind,
      title
    }
  });
  win.once('ready-to-show', () => {
    win.showInactive();
    win.setAlwaysOnTop(true, 'floating');
  });
  win.on('closed', () => {
    pinWindows.delete(webContentsId);
  });
  return win;
}

function pinForSender(sender) {
  return pinWindows.get(sender.id) || null;
}

function createOverlayWindow(display, shot, mode) {
  const bounds = display.bounds;
  const win = new BrowserWindow({
    x: bounds.x,
    y: bounds.y,
    width: bounds.width,
    height: bounds.height,
    show: false,
    frame: false,
    transparent: false,
    backgroundColor: '#000000',
    resizable: false,
    movable: false,
    minimizable: false,
    maximizable: false,
    fullscreenable: true,
    skipTaskbar: true,
    alwaysOnTop: true,
    hasShadow: false,
    enableLargerThanScreen: true,
    title: 'SnapX Capture Overlay',
    webPreferences: {
      preload: path.join(__dirname, 'overlay-preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
      backgroundThrottling: false
    }
  });

  win.setAlwaysOnTop(true, 'screen-saver');
  win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  win.loadFile(path.join(__dirname, 'overlay.html'));
  win.webContents.once('did-finish-load', () => {
    win.webContents.send('overlay:init', {
      screenshot: shot.dataUrl,
      width: shot.width,
      height: shot.height,
      displayLabel: display.label || `Display ${displayList().findIndex((d) => d.id === display.id) + 1}`,
      mode,
      scaleFactor: display.scaleFactor
    });
    win.show();
    win.setBounds({ x: bounds.x, y: bounds.y, width: bounds.width, height: bounds.height });
    win.moveTop();
    win.focus();
    registerOverlayShortcuts();
  });
  win.on('blur', () => {
    if (overlaySession && overlayWindow === win && !win.isDestroyed()) scheduleOverlayRefocus();
  });
  win.on('closed', () => {
    clearTimeout(overlayRefocusTimer);
    unregisterOverlayShortcuts();
    overlayWindow = null;
    if (overlaySession) {
      const sessionRef = overlaySession;
      overlaySession = null;
      sessionRef.resolve(null);
      restoreCaptureWindows();
    }
  });
  return win;
}

async function grabDisplay(displayId) {
  const display = displayForId(displayId);
  const requestedWidth = Math.max(640, Math.round(display.bounds.width * display.scaleFactor));
  const requestedHeight = Math.max(480, Math.round(display.bounds.height * display.scaleFactor));
  const sources = await desktopCapturer.getSources({
    types: ['screen'],
    thumbnailSize: { width: requestedWidth, height: requestedHeight },
    fetchWindowIcons: false
  });

  let source = sources.find((entry) => String(entry.display_id) === String(display.id));
  if (!source) {
    const displays = screen.getAllDisplays();
    const index = displays.findIndex((entry) => entry.id === display.id);
    source = sources[index] || sources[0];
  }
  if (!source) throw new Error('No display source was available.');

  const image = source.thumbnail;
  if (!image || image.isEmpty()) throw new Error('Screen capture returned an empty image. Check screen recording permission.');

  return {
    dataUrl: image.toDataURL(),
    width: image.getSize().width,
    height: image.getSize().height,
    displayId: display.id,
    displayLabel: display.label || 'Display',
    scaleFactor: display.scaleFactor
  };
}

async function captureRegion(mode = 'rect') {
  if (focusCaptureOverlay(true)) return null;
  if (overlayWindow) return null;
  hideCaptureWindows();
  await wait(220);

  let display;
  let shot;
  try {
    display = screen.getDisplayNearestPoint(screen.getCursorScreenPoint());
    shot = await grabDisplay(display.id);
  } catch (error) {
    restoreCaptureWindows();
    throw error;
  }

  const win = createOverlayWindow(display, shot, mode);
  overlayWindow = win;

  return new Promise((resolve) => {
    overlaySession = { resolve, display, shot, win };
  });
}

function finishOverlay(result) {
  if (!overlaySession) return;
  clearTimeout(overlayRefocusTimer);
  unregisterOverlayShortcuts();
  const sessionRef = overlaySession;
  overlaySession = null;
  const win = overlayWindow;
  overlayWindow = null;
  try {
    if (win && !win.isDestroyed()) win.close();
  } catch (error) {
    console.warn('[SnapX] Could not close the capture overlay:', error.message);
    try {
      if (win && !win.isDestroyed()) win.destroy();
    } catch {
      /* The window went away on its own. */
    }
  }
  try {
    restoreCaptureWindows();
  } finally {
    sessionRef.resolve(result);
  }
}

async function listCaptureSources(types = ['screen', 'window']) {
  const sources = await desktopCapturer.getSources({
    types,
    thumbnailSize: { width: 640, height: 400 },
    fetchWindowIcons: true
  });

  return sources
    .filter((source) => {
      const name = (source.name || '').toLowerCase();
      return !name.includes('snapx capture overlay') && !name.includes('snapx toolbar');
    })
    .map((source) => ({
      id: source.id,
      name: source.name,
      displayId: source.display_id || null,
      thumbnail: source.thumbnail?.isEmpty() ? null : source.thumbnail.toDataURL(),
      appIcon: source.appIcon && !source.appIcon.isEmpty() ? source.appIcon.toDataURL() : null
    }));
}

async function captureSource(sourceId, hideApp = false) {
  if (!sourceId) throw new Error('No capture source selected.');
  if (focusCaptureOverlay(true)) return null;
  if (hideApp) {
    hideCaptureWindows();
    await wait(220);
  }
  try {
    let sources = await desktopCapturer.getSources({
      types: ['screen', 'window'],
      thumbnailSize: { width: 0, height: 0 },
      fetchWindowIcons: true
    });
    let source = sources.find((entry) => entry.id === sourceId);
    let image = source?.thumbnail;
    if (!source || !image || image.isEmpty()) {
      const display = screen.getDisplayNearestPoint(screen.getCursorScreenPoint());
      const width = Math.max(640, Math.round(display.bounds.width * display.scaleFactor));
      const height = Math.max(480, Math.round(display.bounds.height * display.scaleFactor));
      sources = await desktopCapturer.getSources({
        types: ['screen', 'window'],
        thumbnailSize: { width, height },
        fetchWindowIcons: true
      });
      source = sources.find((entry) => entry.id === sourceId);
      image = source?.thumbnail;
    }
    if (!source) throw new Error('That window is no longer available.');
    if (!image || image.isEmpty()) throw new Error('That window returned an empty capture.');
    return {
      dataUrl: image.toDataURL(),
      width: image.getSize().width,
      height: image.getSize().height,
      sourceName: source.name,
      displayId: source.display_id || null,
      kind: source.id.startsWith('screen:') ? 'display' : 'window'
    };
  } finally {
    if (hideApp) restoreCaptureWindows();
  }
}

async function captureDisplay(displayId, hideApp = true) {
  if (focusCaptureOverlay(true)) return null;
  if (hideApp) {
    hideCaptureWindows();
    await wait(220);
  }
  try {
    return await grabDisplay(displayId);
  } finally {
    if (hideApp) restoreCaptureWindows();
  }
}

async function captureAllDisplays() {
  if (focusCaptureOverlay(true)) return null;
  hideCaptureWindows();
  await wait(220);
  try {
    const displays = screen.getAllDisplays();
    const results = [];
    for (const display of displays) {
      const shot = await grabDisplay(display.id);
      results.push(shot);
    }
    return results;
  } finally {
    restoreCaptureWindows();
  }
}

function parseDataUrl(dataUrl) {
  const match = /^data:(image\/(png|jpeg|jpg|webp|gif));base64,([a-zA-Z0-9+/=\s]+)$/.exec(String(dataUrl || ''));
  if (!match) throw new Error('Unsupported image data.');
  const mime = match[1] === 'image/jpg' ? 'image/jpeg' : match[1];
  const ext = mime.split('/')[1].replace('jpeg', 'jpg');
  const buffer = Buffer.from(match[3].replace(/\s/g, ''), 'base64');
  if (!buffer.length) throw new Error('The image was empty.');
  if (buffer.length > 80 * 1024 * 1024) throw new Error('Image is too large (80 MB limit).');
  return { mime, ext, buffer };
}

function titleFromSource(source) {
  if (source === 'window') return 'Window capture';
  if (source === 'region' || source === 'lasso') return 'Region capture';
  if (source === 'multi') return 'All displays';
  return 'Desktop capture';
}

async function addGalleryItem(payload) {
  const { dataUrl, title, width, height, source = 'display', tags = [], favorite = false } = payload || {};
  const parsed = parseDataUrl(dataUrl);
  const id = crypto.randomUUID();
  const stamp = new Date();
  const base = `snapx-${stamp.toISOString().replace(/[-:T]/g, '').slice(0, 14)}-${id.slice(0, 6)}`;
  const fileName = `${base}.${parsed.ext}`;
  const target = path.join(galleryDir, fileName);
  await fsp.writeFile(target, parsed.buffer);

  let thumbName = null;
  if (parsed.mime !== 'image/gif') {
    try {
      const image = nativeImage.createFromDataURL(dataUrl);
      if (!image.isEmpty()) {
        const size = image.getSize();
        const maxWidth = 720;
        const ratio = Math.min(1, maxWidth / size.width);
        const thumb = image.resize({
          width: Math.max(1, Math.round(size.width * ratio)),
          height: Math.max(1, Math.round(size.height * ratio)),
          quality: 'good'
        });
        thumbName = `${base}-thumb.jpg`;
        await fsp.writeFile(path.join(galleryDir, thumbName), thumb.toJPEG(82));
      }
    } catch {
      thumbName = null;
    }
  }

  const item = {
    id,
    fileName,
    thumbName,
    title: String(title || titleFromSource(source)).slice(0, 120),
    createdAt: stamp.toISOString(),
    width: Number(width) || 0,
    height: Number(height) || 0,
    bytes: parsed.buffer.length,
    source,
    kind: parsed.ext === 'gif' ? 'gif' : 'image',
    mime: parsed.mime,
    tags: Array.isArray(tags) ? tags.slice(0, 12).map((tag) => String(tag).slice(0, 32)) : [],
    favorite: Boolean(favorite)
  };

  gallery.items.unshift(item);
  await writeJson(galleryFile, gallery);
  return decorateItem(item);
}

const MAX_CAPTURE_VERSIONS = 20;

function safeFileStem(name, fallback = 'snapx-capture') {
  return String(name || fallback)
    .replace(/[\\/:*?"<>|]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 80) || fallback;
}

async function writeGalleryThumb(source, destination, fromDataUrl = false) {
  const image = fromDataUrl ? nativeImage.createFromDataURL(source) : nativeImage.createFromPath(source);
  if (!image || image.isEmpty()) return false;
  const size = image.getSize();
  if (!size.width || !size.height) return false;
  const ratio = Math.min(1, 720 / size.width);
  const thumb = image.resize({
    width: Math.max(1, Math.round(size.width * ratio)),
    height: Math.max(1, Math.round(size.height * ratio)),
    quality: 'good'
  });
  await fsp.writeFile(destination, thumb.toJPEG(82));
  return true;
}

function getVersionUrl(version) {
  return version?.fileName ? `snapx://capture/${encodeURIComponent(version.fileName)}` : '';
}

function getVersionThumbUrl(version) {
  return version?.thumbName
    ? `snapx://capture/${encodeURIComponent(version.thumbName)}`
    : getVersionUrl(version);
}

function decorateVersion(version) {
  return {
    ...version,
    url: getVersionUrl(version),
    thumbnailUrl: getVersionThumbUrl(version)
  };
}

async function trimCaptureVersions(item) {
  if (!Array.isArray(item.versions)) {
    item.versions = [];
    return;
  }
  while (item.versions.length > MAX_CAPTURE_VERSIONS) {
    const removed = item.versions.pop();
    for (const name of [removed?.fileName, removed?.thumbName]) {
      if (!name) continue;
      await fsp.rm(path.join(galleryDir, name), { force: true }).catch(() => {});
    }
  }
}

async function archiveCurrentVersion(item, label = 'Before edit') {
  const currentPath = path.join(galleryDir, item.fileName);
  if (!fs.existsSync(currentPath)) return null;
  const ext = path.extname(item.fileName) || '.png';
  const stem = path.basename(item.fileName, ext);
  const token = `${Date.now()}-${crypto.randomBytes(2).toString('hex')}`;
  const fileName = `${stem}-v${token}${ext}`;
  await fsp.copyFile(currentPath, path.join(galleryDir, fileName));

  let thumbName = null;
  if (item.thumbName && fs.existsSync(path.join(galleryDir, item.thumbName))) {
    thumbName = `${stem}-v${token}-thumb.jpg`;
    await fsp.copyFile(path.join(galleryDir, item.thumbName), path.join(galleryDir, thumbName)).catch(() => { thumbName = null; });
  }
  if (!thumbName && ext !== '.gif') {
    thumbName = `${stem}-v${token}-thumb.jpg`;
    const made = await writeGalleryThumb(path.join(galleryDir, fileName), path.join(galleryDir, thumbName)).catch(() => false);
    if (!made) thumbName = null;
  }

  const version = {
    id: crypto.randomUUID(),
    fileName,
    thumbName,
    label: String(label || 'Before edit').slice(0, 80),
    title: item.title,
    source: item.source,
    width: Number(item.width) || 0,
    height: Number(item.height) || 0,
    bytes: fs.statSync(path.join(galleryDir, fileName)).size,
    tags: Array.isArray(item.tags) ? item.tags.slice(0, 12) : [],
    createdAt: new Date().toISOString()
  };
  if (!Array.isArray(item.versions)) item.versions = [];
  item.versions.unshift(version);
  await trimCaptureVersions(item);
  return version;
}

async function commitGalleryVersion(id, payload = {}) {
  const item = gallery.items.find((entry) => entry.id === id);
  if (!item) throw new Error('Capture not found.');
  const parsed = parseDataUrl(payload.dataUrl);
  if (!['image/png', 'image/jpeg', 'image/webp'].includes(parsed.mime)) {
    throw new Error('Versions can only be saved as PNG, JPEG, or WebP.');
  }

  const archived = await archiveCurrentVersion(item, payload.label || 'Before update');
  const stamp = Date.now();
  const base = `snapx-${new Date(stamp).toISOString().replace(/[-:T]/g, '').slice(0, 14)}-${id.slice(0, 6)}`;
  const fileName = `${base}.${parsed.ext}`;
  await fsp.writeFile(path.join(galleryDir, fileName), parsed.buffer);

  let thumbName = null;
  if (parsed.mime !== 'image/gif') {
    thumbName = `${base}-thumb.jpg`;
    const made = await writeGalleryThumb(payload.dataUrl, path.join(galleryDir, thumbName), true).catch(() => false);
    if (!made) thumbName = null;
  }

  const oldFiles = [item.fileName, item.thumbName].filter(Boolean);
  item.fileName = fileName;
  item.thumbName = thumbName;
  item.bytes = parsed.buffer.length;
  item.mime = parsed.mime;
  item.kind = parsed.ext === 'gif' ? 'gif' : 'image';
  item.width = Math.max(0, Math.round(Number(payload.width) || 0));
  item.height = Math.max(0, Math.round(Number(payload.height) || 0));
  if (typeof payload.title === 'string' && payload.title.trim()) item.title = payload.title.trim().slice(0, 120);
  if (Array.isArray(payload.tags)) item.tags = payload.tags.slice(0, 12).map((tag) => String(tag).slice(0, 32));
  item.updatedAt = new Date().toISOString();
  for (const name of oldFiles) {
    await fsp.rm(path.join(galleryDir, name), { force: true }).catch(() => {});
  }
  await writeJson(galleryFile, gallery);
  return { item: decorateItem(item), archived: archived ? decorateVersion(archived) : null };
}

async function restoreGalleryVersion(id, versionId) {
  const item = gallery.items.find((entry) => entry.id === id);
  if (!item) throw new Error('Capture not found.');
  const version = (item.versions || []).find((entry) => entry.id === versionId);
  if (!version) throw new Error('That version is no longer available.');
  const versionPath = path.join(galleryDir, version.fileName);
  if (!fs.existsSync(versionPath)) throw new Error('That version file is missing.');

  const ext = path.extname(version.fileName) || '.png';
  const stamp = Date.now();
  const base = `snapx-${new Date(stamp).toISOString().replace(/[-:T]/g, '').slice(0, 14)}-${id.slice(0, 6)}`;
  const fileName = `${base}${ext}`;
  await fsp.copyFile(versionPath, path.join(galleryDir, fileName));

  let thumbName = null;
  if (version.thumbName && fs.existsSync(path.join(galleryDir, version.thumbName))) {
    thumbName = `${base}-thumb.jpg`;
    await fsp.copyFile(path.join(galleryDir, version.thumbName), path.join(galleryDir, thumbName)).catch(() => { thumbName = null; });
  }
  if (!thumbName && ext !== '.gif') {
    thumbName = `${base}-thumb.jpg`;
    const made = await writeGalleryThumb(path.join(galleryDir, fileName), path.join(galleryDir, thumbName)).catch(() => false);
    if (!made) thumbName = null;
  }

  await archiveCurrentVersion(item, 'Before restore');
  const oldFiles = [item.fileName, item.thumbName].filter(Boolean);
  item.fileName = fileName;
  item.thumbName = thumbName;
  item.bytes = fs.statSync(path.join(galleryDir, fileName)).size;
  item.mime = ext === '.jpg' || ext === '.jpeg' ? 'image/jpeg' : ext === '.webp' ? 'image/webp' : ext === '.gif' ? 'image/gif' : 'image/png';
  item.kind = ext === '.gif' ? 'gif' : 'image';
  item.width = Number(version.width) || item.width;
  item.height = Number(version.height) || item.height;
  if (version.title) item.title = String(version.title).slice(0, 120);
  if (Array.isArray(version.tags)) item.tags = version.tags.slice(0, 12);
  item.updatedAt = new Date().toISOString();
  for (const name of oldFiles) {
    await fsp.rm(path.join(galleryDir, name), { force: true }).catch(() => {});
  }
  await trimCaptureVersions(item);
  await writeJson(galleryFile, gallery);
  return decorateItem(item);
}

async function updateGalleryItems(ids, patch = {}) {
  const wanted = new Set((Array.isArray(ids) ? ids : []).map(String));
  if (!wanted.size) return [];
  const updated = [];
  for (const item of gallery.items) {
    if (!wanted.has(item.id)) continue;
    if (typeof patch.favorite === 'boolean') item.favorite = patch.favorite;
    if (Array.isArray(patch.tags)) item.tags = patch.tags.slice(0, 12).map((tag) => String(tag).slice(0, 32));
    item.updatedAt = new Date().toISOString();
    updated.push(decorateItem(item));
  }
  if (updated.length) await writeJson(galleryFile, gallery);
  return updated;
}

async function tagGalleryItems(ids, payload = {}) {
  const wanted = new Set((Array.isArray(ids) ? ids : []).map(String));
  const add = (Array.isArray(payload.add) ? payload.add : []).map((tag) => String(tag).trim().toLowerCase()).filter(Boolean).slice(0, 12);
  const remove = new Set((Array.isArray(payload.remove) ? payload.remove : []).map((tag) => String(tag).trim().toLowerCase()));
  if (!wanted.size || (!add.length && !remove.size)) return [];
  const updated = [];
  for (const item of gallery.items) {
    if (!wanted.has(item.id)) continue;
    const existing = Array.isArray(item.tags) ? item.tags : [];
    item.tags = [...new Set([...existing, ...add])].filter((tag) => !remove.has(tag)).slice(0, 12);
    item.updatedAt = new Date().toISOString();
    updated.push(decorateItem(item));
  }
  if (updated.length) await writeJson(galleryFile, gallery);
  return updated;
}

async function removeGalleryItems(ids) {
  const wanted = new Set((Array.isArray(ids) ? ids : []).map(String));
  if (!wanted.size) return 0;
  const keep = [];
  const removed = [];
  for (const item of gallery.items) {
    if (wanted.has(item.id)) removed.push(item);
    else keep.push(item);
  }
  gallery.items = keep;
  for (const item of removed) {
    for (const name of [item.fileName, item.thumbName]) {
      if (name) await fsp.rm(path.join(galleryDir, name), { force: true }).catch(() => {});
    }
    for (const version of item.versions || []) {
      for (const name of [version.fileName, version.thumbName]) {
        if (name) await fsp.rm(path.join(galleryDir, name), { force: true }).catch(() => {});
      }
    }
  }
  if (removed.length) await writeJson(galleryFile, gallery);
  return removed.length;
}

async function exportGalleryBatch(ids) {
  const wanted = new Set((Array.isArray(ids) ? ids : []).map(String));
  const items = gallery.items.filter((item) => wanted.has(item.id));
  if (!items.length) return null;
  const { canceled, filePaths } = await dialog.showOpenDialog(mainWindow, {
    title: 'Export captures to folder',
    buttonLabel: 'Export here',
    properties: ['openDirectory', 'createDirectory']
  });
  if (canceled || !filePaths?.[0]) return null;
  const directory = filePaths[0];
  const used = new Set();
  let count = 0;
  for (const item of items) {
    const ext = path.extname(item.fileName) || '.png';
    const stem = safeFileStem(item.title);
    let name = `${stem}${ext}`;
    let index = 2;
    while (used.has(name.toLowerCase())) {
      name = `${stem} (${index})${ext}`;
      index += 1;
    }
    used.add(name.toLowerCase());
    await fsp.copyFile(path.join(galleryDir, item.fileName), path.join(directory, name));
    count += 1;
  }
  return { directory, count };
}


async function removeGalleryItem(id) {
  const index = gallery.items.findIndex((item) => item.id === id);
  if (index < 0) return false;
  const [item] = gallery.items.splice(index, 1);
  for (const name of [item.fileName, item.thumbName]) {
    if (!name) continue;
    const target = path.join(galleryDir, name);
    if (path.dirname(target) === galleryDir) {
      await fsp.rm(target, { force: true }).catch(() => {});
    }
  }
  for (const version of item.versions || []) {
    for (const name of [version.fileName, version.thumbName]) {
      if (!name) continue;
      await fsp.rm(path.join(galleryDir, name), { force: true }).catch(() => {});
    }
  }
  await writeJson(galleryFile, gallery);
  return true;
}

async function updateGalleryItem(id, patch) {
  const item = gallery.items.find((entry) => entry.id === id);
  if (!item) throw new Error('Capture not found.');
  if (typeof patch.title === 'string') item.title = patch.title.slice(0, 120);
  if (typeof patch.favorite === 'boolean') item.favorite = patch.favorite;
  if (Array.isArray(patch.tags)) item.tags = patch.tags.slice(0, 12).map((tag) => String(tag).slice(0, 32));
  await writeJson(galleryFile, gallery);
  return decorateItem(item);
}

async function exportGalleryItem(id) {
  const item = gallery.items.find((entry) => entry.id === id);
  if (!item) throw new Error('Capture not found.');
  const ext = path.extname(item.fileName) || '.png';
  const { canceled, filePath } = await dialog.showSaveDialog(mainWindow, {
    title: 'Export capture',
    defaultPath: path.join(app.getPath('pictures'), `${item.title.replace(/[\\/:*?"<>|]/g, '-')}${ext}`),
    filters: [
      { name: 'Image', extensions: [ext.replace('.', '') || 'png'] },
      { name: 'All files', extensions: ['*'] }
    ]
  });
  if (canceled || !filePath) return null;
  await fsp.copyFile(path.join(galleryDir, item.fileName), filePath);
  return filePath;
}

function ensureTempFile(dataUrl, extension = 'png') {
  const parsed = parseDataUrl(dataUrl);
  const file = path.join(app.getPath('temp'), `snapx-${Date.now()}-${crypto.randomBytes(3).toString('hex')}.${extension}`);
  fs.writeFileSync(file, parsed.buffer);
  return file;
}

async function shareDiscord({ dataUrl, message = '' }) {
  const webhook = getSecret('discordWebhook');
  if (!webhook) throw new Error('Add a Discord webhook in Settings → Integrations first.');
  const parsed = parseDataUrl(dataUrl);
  let buffer = parsed.buffer;
  let mime = parsed.mime;
  if (buffer.length > 7.5 * 1024 * 1024) {
    const image = nativeImage.createFromDataURL(dataUrl);
    const size = image.getSize();
    const ratio = Math.min(1, 1920 / size.width);
    buffer = image.resize({
      width: Math.round(size.width * ratio),
      height: Math.round(size.height * ratio),
      quality: 'best'
    }).toPNG();
    mime = 'image/png';
  }
  const form = new FormData();
  form.append('payload_json', JSON.stringify({
    content: String(message || '').slice(0, 1800),
    username: 'SnapX Pro',
    avatar_url: 'https://cdn.discordapp.com/embed/avatars/0.png'
  }));
  form.append('file', new Blob([buffer], { type: mime }), `snapx-${Date.now()}.${mime.split('/')[1].replace('jpeg', 'jpg')}`);
  const response = await fetch(webhook, { method: 'POST', body: form });
  if (!response.ok) {
    const text = await response.text().catch(() => '');
    throw new Error(`Discord upload failed (${response.status}). ${text.slice(0, 180)}`);
  }
  const data = await response.json();
  return {
    url: data.attachments?.[0]?.url || null,
    message: 'Uploaded to Discord'
  };
}

async function shareImgur({ dataUrl, title = 'SnapX Pro capture' }) {
  const clientId = getSecret('imgurClientId');
  if (!clientId) throw new Error('Add your Imgur Client ID in Settings → Integrations first.');
  const parsed = parseDataUrl(dataUrl);
  let base64 = parsed.buffer.toString('base64');
  let mime = parsed.mime;
  if (parsed.buffer.length > 9 * 1024 * 1024) {
    const image = nativeImage.createFromDataURL(dataUrl);
    const size = image.getSize();
    const ratio = Math.min(1, 1920 / size.width);
    base64 = image.resize({
      width: Math.round(size.width * ratio),
      height: Math.round(size.height * ratio),
      quality: 'best'
    }).toPNG().toString('base64');
    mime = 'image/png';
  }
  const form = new FormData();
  form.append('image', base64);
  form.append('type', 'base64');
  form.append('title', String(title).slice(0, 120));
  const response = await fetch('https://api.imgur.com/3/image', {
    method: 'POST',
    headers: { Authorization: `Client-ID ${clientId}` },
    body: form
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok || !data.success) {
    throw new Error(data?.data?.error || `Imgur upload failed (${response.status}).`);
  }
  return { url: data.data.link, message: 'Uploaded to Imgur' };
}

function normalizeAiImage(dataUrl) {
  const parsed = parseDataUrl(dataUrl);
  if (parsed.buffer.length <= 3.5 * 1024 * 1024) return dataUrl;
  const image = nativeImage.createFromDataURL(dataUrl);
  const size = image.getSize();
  const ratio = Math.min(1, 1600 / Math.max(size.width, size.height));
  return `data:image/jpeg;base64,${image.resize({
    width: Math.max(1, Math.round(size.width * ratio)),
    height: Math.max(1, Math.round(size.height * ratio)),
    quality: 'good'
  }).toJPEG(88).toString('base64')}`;
}

const AI_PROMPTS = {
  ocr: 'Read the supplied screenshot and transcribe every piece of visible text exactly, preserving reading order and line breaks. Return only the transcribed text. Do not wrap it in markdown fences.',
  summary: 'Analyze this screenshot. Return strict JSON with keys: title (short), summary (2-3 sentences), bullets (array of 3-5 short strings), tags (array of 3-6 short lowercase tags). Do not include markdown fences.',
  code: 'Extract the code visible in this screenshot. Return strict JSON with keys: language, code, explanation. Preserve the code exactly. Do not include markdown fences around the JSON.',
  blur: 'Find sensitive information in this screenshot such as email addresses, passwords, API keys, phone numbers, payment details, and personal names. Return strict JSON with a single key "regions" whose value is an array of objects with normalized coordinates x,y,w,h in the range 0-1, a label, and confidence 0-1. Only include regions that are actually sensitive. Do not include markdown fences.',
  remove: 'Describe how to remove the main object from this screenshot and what background should fill its place. Return strict JSON with keys: object, description, fill. Do not include markdown fences.',
  describe: 'Describe this screenshot in detail, focusing on UI elements, colors, and any actionable content.'
};

function normalizeAiBaseUrl(value) {
  const raw = String(value ?? '').trim();
  if (!raw) throw new Error('Enter the local AI server address first.');
  let url;
  try {
    url = new URL(raw);
  } catch {
    throw new Error('Enter a valid address, for example http://127.0.0.1:11434/v1.');
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new Error('The local AI address must start with http:// or https://.');
  }
  if (url.username || url.password) {
    throw new Error('Remove the username and password from the server address.');
  }
  url.search = '';
  url.hash = '';
  let pathname = url.pathname.replace(/\/+$/, '');
  if (!pathname) pathname = '/v1';
  url.pathname = pathname;
  return url.toString().replace(/\/+$/, '');
}

function extractAiText(content) {
  if (typeof content === 'string') return content;
  if (Array.isArray(content)) {
    return content.map((part) => {
      if (typeof part === 'string') return part;
      if (part && typeof part.text === 'string') return part.text;
      return '';
    }).join('');
  }
  return '';
}

function aiErrorMessage(data, fallback) {
  const error = data?.error;
  if (typeof error === 'string' && error.trim()) return error.trim();
  if (error && typeof error.message === 'string' && error.message.trim()) return error.message.trim();
  if (typeof data?.message === 'string' && data.message.trim()) return data.message.trim();
  return fallback;
}

function aiNetworkMessage(error, { provider, baseUrl, timeout }) {
  if (error?.name === 'AbortError') return timeout || 'The AI request timed out.';
  if (provider === 'local') {
    const code = error?.cause?.code || error?.code || '';
    const refused = code === 'ECONNREFUSED' ? ' The server refused the connection.' : '';
    return `Could not reach the local AI server at ${baseUrl}. Make sure Ollama or LM Studio is running and the address is correct.${refused}`;
  }
  return 'Could not reach OpenAI. Check your internet connection and try again.';
}

function aiProviderConfig() {
  if (settings.ai?.provider === 'local') {
    return {
      provider: 'local',
      baseUrl: normalizeAiBaseUrl(settings.ai?.localBaseUrl),
      model: String(settings.ai?.localModel || '').trim() || 'llava',
      apiKey: ''
    };
  }
  return {
    provider: 'openai',
    baseUrl: 'https://api.openai.com/v1',
    model: String(settings.ai?.model || 'gpt-4o-mini').trim() || 'gpt-4o-mini',
    apiKey: getSecret('openaiKey')
  };
}

async function runAiAnalysis({ action, imageDataUrl, prompt, model }) {
  if (!action || !AI_PROMPTS[action]) {
    return { ok: false, error: 'bad-action', message: 'Unknown AI action.' };
  }
  let config;
  try {
    config = aiProviderConfig();
  } catch (error) {
    return { ok: false, error: 'bad-config', message: error.message };
  }
  if (config.provider === 'openai' && !config.apiKey) {
    return {
      ok: false,
      error: 'no-key',
      message: 'Connect an OpenAI API key, or switch SnapX AI to a local server in Settings.'
    };
  }
  const normalized = normalizeAiImage(imageDataUrl);
  if (!normalized) {
    return { ok: false, error: 'bad-image', message: 'This capture could not be prepared for AI analysis.' };
  }
  const chosenModel = String(model || config.model).trim().slice(0, 200);
  if (!chosenModel) {
    return {
      ok: false,
      error: 'no-model',
      message: config.provider === 'local'
        ? 'Choose a local vision model in Settings.'
        : 'Choose an OpenAI model in Settings.'
    };
  }
  const instruction = prompt ? `${AI_PROMPTS[action]}\n\nUser instruction: ${prompt}` : AI_PROMPTS[action];
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), config.provider === 'local' ? 180000 : 90000);
  const headers = { 'Content-Type': 'application/json' };
  if (config.apiKey) headers.Authorization = `Bearer ${config.apiKey}`;
  const imageContent = config.provider === 'local'
    ? { url: normalized }
    : { url: normalized, detail: 'high' };
  try {
    const response = await fetch(`${config.baseUrl}/chat/completions`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        model: chosenModel,
        messages: [
          {
            role: 'user',
            content: [
              { type: 'text', text: instruction },
              { type: 'image_url', image_url: imageContent }
            ]
          }
        ],
        max_tokens: 1800,
        temperature: 0.2
      }),
      signal: controller.signal
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      return {
        ok: false,
        error: 'api-error',
        message: aiErrorMessage(data, `${config.provider === 'local' ? 'Local AI' : 'OpenAI'} request failed (${response.status}).`)
      };
    }
    const text = extractAiText(data?.choices?.[0]?.message?.content);
    let parsed = null;
    if (['summary', 'code', 'blur', 'remove'].includes(action)) {
      try {
        const cleaned = text.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, '').trim();
        parsed = JSON.parse(cleaned);
      } catch {
        parsed = null;
      }
    }
    return { ok: true, text, parsed, model: chosenModel, provider: config.provider };
  } catch (error) {
    return {
      ok: false,
      error: 'network',
      message: aiNetworkMessage(error, {
        provider: config.provider,
        baseUrl: config.baseUrl,
        timeout: config.provider === 'local'
          ? 'The local AI request timed out. Large vision models can take a while on the first run.'
          : 'The AI request timed out.'
      })
    };
  } finally {
    clearTimeout(timer);
  }
}

async function testAiConnection({ provider, baseUrl } = {}) {
  const chosenProvider = provider === 'local' ? 'local' : 'openai';
  const headers = { 'Content-Type': 'application/json' };
  let endpoint;
  let displayBase = 'https://api.openai.com/v1';
  if (chosenProvider === 'local') {
    let normalized;
    try {
      normalized = normalizeAiBaseUrl(baseUrl || settings.ai?.localBaseUrl);
    } catch (error) {
      return { ok: false, error: 'bad-config', message: error.message };
    }
    endpoint = `${normalized}/models`;
    displayBase = normalized;
  } else {
    const apiKey = getSecret('openaiKey');
    if (!apiKey) return { ok: false, error: 'no-key', message: 'Add an OpenAI API key first.' };
    endpoint = 'https://api.openai.com/v1/models';
    headers.Authorization = `Bearer ${apiKey}`;
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15000);
  try {
    const response = await fetch(endpoint, { headers, signal: controller.signal });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      return {
        ok: false,
        error: 'api-error',
        message: aiErrorMessage(data, `${chosenProvider === 'local' ? 'Local server' : 'OpenAI'} returned ${response.status}.`)
      };
    }
    const models = Array.isArray(data?.data)
      ? data.data.map((item) => String(item?.id || '').trim()).filter(Boolean).slice(0, 24)
      : [];
    return {
      ok: true,
      models,
      message: models.length
        ? `Connected. ${models.length} model${models.length === 1 ? '' : 's'} available.`
        : 'Connected to the AI server.'
    };
  } catch (error) {
    return {
      ok: false,
      error: 'network',
      message: aiNetworkMessage(error, {
        provider: chosenProvider,
        baseUrl: displayBase,
        timeout: 'The connection timed out.'
      })
    };
  } finally {
    clearTimeout(timer);
  }
}

function bufferFromClipBytes(value) {
  if (Buffer.isBuffer(value)) return value;
  if (value instanceof Uint8Array) return Buffer.from(value.buffer, value.byteOffset, value.byteLength);
  if (value instanceof ArrayBuffer) return Buffer.from(value);
  if (Array.isArray(value)) return Buffer.from(value);
  if (value?.type === 'Buffer' && Array.isArray(value.data)) return Buffer.from(value.data);
  throw new Error('Unsupported clip data.');
}

async function writeRecordingFile(buffer, { extension = 'webm', title = 'SnapX recording', chapters = [], duration = 0, kind = 'recording', prefix = 'snapx', notify = true } = {}) {
  const ext = String(extension || 'webm').replace(/[^a-z0-9]/gi, '').toLowerCase() || 'webm';
  const safePrefix = String(prefix || 'snapx').replace(/[^a-z0-9-]/gi, '').toLowerCase() || 'snapx';
  const safeChapters = Array.isArray(chapters)
    ? chapters
      .map((chapter) => ({
        t: Math.max(0, Math.round(Number(chapter?.t) || 0)),
        label: String(chapter?.label || '').trim().slice(0, 80)
      }))
      .filter((chapter) => chapter.label)
      .slice(0, 200)
    : [];
  const stamp = new Date().toISOString().replace(/[-:T]/g, '').slice(0, 14);
  let fileName = `${safePrefix}-${stamp}.${ext}`;
  let suffix = 1;
  while (fs.existsSync(path.join(recordingsDir, fileName))) {
    fileName = `${safePrefix}-${stamp}-${suffix}.${ext}`;
    suffix += 1;
  }
  const filePath = path.join(recordingsDir, fileName);
  await fsp.writeFile(filePath, buffer);
  let chaptersPath = null;
  if (safeChapters.length) {
    chaptersPath = filePath.replace(/\.[^.]+$/, '.chapters.json');
    await fsp.writeFile(chaptersPath, JSON.stringify({
      file: fileName,
      title,
      duration: Math.max(0, Math.round(Number(duration) || 0)),
      chapters: safeChapters
    }, null, 2), 'utf8');
  }
  if (notify && Notification.isSupported() && settings.behavior?.notify) {
    const notification = new Notification({
      title: kind === 'clip' ? 'Clip saved' : 'Recording saved',
      body: kind === 'clip'
        ? `SnapX Pro saved a ${Math.max(1, Math.round(Number(duration) / 1000))}s clip to Videos.`
        : `SnapX Pro saved ${fileName} to Videos${safeChapters.length ? ` with ${safeChapters.length} chapters` : ''}.`
    });
    notification.on('click', () => shell.showItemInFolder(filePath));
    notification.show();
  }
  return { filePath, fileName, chaptersPath, chapters: safeChapters, kind: 'video' };
}

async function saveRecording({ dataUrl, extension = 'webm', title = 'SnapX recording', chapters = [], duration = 0, kind = 'recording' }) {
  const match = /^data:(video\/webm|image\/gif|image\/png)(?:;[^;]*)*;base64,([\s\S]+)$/.exec(String(dataUrl || ''));
  if (!match) throw new Error('Unsupported recording data.');
  const ext = String(extension || (match[1] === 'image/gif' ? 'gif' : 'webm')).replace(/[^a-z0-9]/gi, '').toLowerCase();
  const buffer = Buffer.from(match[2], 'base64');
  if (ext === 'gif') {
    const item = await addGalleryItem({
      dataUrl: `data:image/gif;base64,${match[2]}`,
      title,
      width: 0,
      height: 0,
      source: 'gif',
      tags: ['recording', 'gif']
    });
    return { filePath: path.join(galleryDir, item.fileName), item, kind: 'gif' };
  }
  return writeRecordingFile(buffer, { extension: ext, title, chapters, duration, kind });
}

async function saveClipRecording({ bytes, extension = 'webm', title = 'SnapX clip', duration = 0 }) {
  const buffer = bufferFromClipBytes(bytes);
  if (!buffer.length) throw new Error('Clip data is empty.');
  return writeRecordingFile(buffer, { extension, title, chapters: [], duration, kind: 'clip' });
}

function sanitizeRecordingChapters(chapters) {
  return Array.isArray(chapters)
    ? chapters
      .map((chapter) => ({
        t: Math.max(0, Math.round(Number(chapter?.t) || 0)),
        label: String(chapter?.label || '').trim().slice(0, 80)
      }))
      .filter((chapter) => chapter.label)
      .slice(0, 200)
    : [];
}

function buildRecordingName(prefix = 'snapx', extension = 'webm') {
  const ext = String(extension || 'webm').replace(/[^a-z0-9]/gi, '').toLowerCase() || 'webm';
  const safePrefix = String(prefix || 'snapx').replace(/[^a-z0-9-]/gi, '').toLowerCase() || 'snapx';
  const stamp = new Date().toISOString().replace(/[-:T]/g, '').slice(0, 14);
  let fileName = `${safePrefix}-${stamp}.${ext}`;
  let suffix = 1;
  while (fs.existsSync(path.join(recordingsDir, fileName))) {
    fileName = `${safePrefix}-${stamp}-${suffix}.${ext}`;
    suffix += 1;
  }
  return { fileName, filePath: path.join(recordingsDir, fileName) };
}

async function writeRecordingChapters(filePath, fileName, title, duration, chapters) {
  if (!chapters.length) return null;
  const chaptersPath = filePath.replace(/\.[^.]+$/, '.chapters.json');
  await fsp.writeFile(chaptersPath, JSON.stringify({
    file: fileName,
    title,
    duration: Math.max(0, Math.round(Number(duration) || 0)),
    chapters
  }, null, 2), 'utf8');
  return chaptersPath;
}

function notifySavedRecording({ fileName, filePath, chapters, kind = 'recording' }) {
  if (!Notification.isSupported() || !settings.behavior?.notify) return;
  const notification = new Notification({
    title: kind === 'clip' ? 'Clip saved' : 'Recording saved',
    body: `SnapX Pro saved ${fileName} to Videos${chapters.length ? ` with ${chapters.length} chapters` : ''}.`
  });
  notification.on('click', () => shell.showItemInFolder(filePath));
  notification.show();
}

async function writeAll(handle, buffer) {
  let offset = 0;
  while (offset < buffer.length) {
    const { bytesWritten } = await handle.write(buffer, offset, buffer.length - offset, null);
    if (!bytesWritten) throw new Error('Could not write recording data to disk.');
    offset += bytesWritten;
  }
}

async function startRecordingFile({ title = 'Screen recording', prefix = 'snapx', extension = 'webm' } = {}) {
  const { fileName, filePath } = buildRecordingName(prefix, extension);
  const handle = await fsp.open(filePath, 'wx');
  const id = crypto.randomUUID();
  activeRecordingSessions.set(id, {
    id,
    filePath,
    fileName,
    title: String(title || 'Screen recording').trim().slice(0, 120) || 'Screen recording',
    handle,
    bytes: 0,
    error: null,
    closed: false,
    chain: Promise.resolve()
  });
  return { id, fileName, filePath };
}

function appendRecordingChunk(sessionId, bytes) {
  const session = activeRecordingSessions.get(String(sessionId || ''));
  if (!session || session.closed) return Promise.reject(new Error('Recording session is not active.'));
  if (session.error) return Promise.reject(session.error);
  let buffer;
  try {
    buffer = Buffer.from(bytes || []);
  } catch {
    return Promise.reject(new Error('Invalid recording data.'));
  }
  if (!buffer.length) return Promise.resolve({ bytes: session.bytes });
  if (buffer.length > 128 * 1024 * 1024) return Promise.reject(new Error('Recording chunk is too large.'));
  session.chain = session.chain.then(async () => {
    if (session.error) throw session.error;
    await writeAll(session.handle, buffer);
    session.bytes += buffer.length;
  }).catch((error) => {
    session.error = session.error || error;
    throw error;
  });
  return session.chain.then(() => ({ bytes: session.bytes }));
}

async function finishRecordingFile(sessionId, { title = '', chapters = [], duration = 0, notify = true } = {}) {
  const session = activeRecordingSessions.get(String(sessionId || ''));
  if (!session) throw new Error('Recording session is no longer active.');
  activeRecordingSessions.delete(session.id);
  let writeError = session.error;
  await session.chain.catch((error) => { writeError = writeError || error; });
  session.closed = true;
  try {
    await session.handle.close();
  } catch (error) {
    writeError = writeError || error;
  }
  if (!session.bytes) {
    await fsp.rm(session.filePath, { force: true }).catch(() => {});
    throw writeError || new Error('The recording was empty.');
  }
  const safeChapters = sanitizeRecordingChapters(chapters);
  const safeTitle = String(title || session.title).trim().slice(0, 120) || session.title;
  let chaptersPath = null;
  try {
    chaptersPath = await writeRecordingChapters(session.filePath, session.fileName, safeTitle, duration, safeChapters);
  } catch (error) {
    writeError = writeError || error;
  }
  if (notify !== false) {
    try {
      notifySavedRecording({ fileName: session.fileName, filePath: session.filePath, chapters: safeChapters });
    } catch {
      /* notifications are optional */
    }
  }
  return {
    filePath: session.filePath,
    fileName: session.fileName,
    chaptersPath,
    chapters: safeChapters,
    kind: 'video',
    bytes: session.bytes,
    partial: Boolean(writeError)
  };
}

async function abortRecordingFile(sessionId) {
  const session = activeRecordingSessions.get(String(sessionId || ''));
  if (!session) return false;
  activeRecordingSessions.delete(session.id);
  session.closed = true;
  await session.chain.catch(() => {});
  await session.handle.close().catch(() => {});
  await fsp.rm(session.filePath, { force: true }).catch(() => {});
  return true;
}

function closeActiveRecordingSessions() {
  for (const session of activeRecordingSessions.values()) {
    session.closed = true;
    try {
      fs.closeSync(session.handle.fd);
    } catch {
      /* already closed */
    }
  }
  activeRecordingSessions.clear();
}

async function getRecordingDiskSpace() {
  try {
    const stats = await fsp.statfs(recordingsDir);
    return {
      free: Number(stats.bavail) * Number(stats.bsize),
      total: Number(stats.blocks) * Number(stats.bsize)
    };
  } catch {
    return null;
  }
}

function setRecordingAwake(active) {
  if (active) {
    if (recordingPowerBlockerId === null) {
      try {
        recordingPowerBlockerId = powerSaveBlocker.start('prevent-display-sleep');
      } catch {
        recordingPowerBlockerId = null;
      }
    }
  } else if (recordingPowerBlockerId !== null) {
    try {
      powerSaveBlocker.stop(recordingPowerBlockerId);
    } catch {
      /* ignore */
    }
    recordingPowerBlockerId = null;
  }
  return recordingPowerBlockerId !== null;
}

function decorateAutoClip(item) {
  const thumbPath = item.thumbName ? path.join(autoclipThumbsDir, item.thumbName) : '';
  return {
    ...item,
    filePath: path.join(recordingsDir, item.fileName),
    url: `snapx://autoclip/${encodeURIComponent(item.fileName)}`,
    thumbnailUrl: thumbPath && fs.existsSync(thumbPath) ? `snapx://autoclip-thumb/${encodeURIComponent(item.thumbName)}` : ''
  };
}

function listAutoClips() {
  autoclips.items = autoclips.items.filter((item) => item?.fileName && fs.existsSync(path.join(recordingsDir, item.fileName)));
  return autoclips.items
    .slice()
    .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
    .map(decorateAutoClip);
}

async function saveAutoClip(payload = {}) {
  const buffer = bufferFromClipBytes(payload.bytes);
  if (!buffer.length) throw new Error('AutoClip data is empty.');
  const metadata = payload.metadata && typeof payload.metadata === 'object' ? payload.metadata : {};
  const duration = Math.max(0, Math.round(Number(metadata.durationMs) || 0));
  const title = String(metadata.title || metadata.eventLabel || 'AutoClip highlight').trim().slice(0, 120);
  const saved = await writeRecordingFile(buffer, {
    extension: 'webm',
    title,
    duration,
    kind: 'clip',
    prefix: 'autoclip',
    notify: true
  });
  const id = crypto.randomUUID();
  let thumbName = null;
  if (payload.thumbnailDataUrl) {
    try {
      const image = nativeImage.createFromDataURL(String(payload.thumbnailDataUrl));
      if (!image.isEmpty()) {
        const size = image.getSize();
        const ratio = Math.min(1, 560 / Math.max(1, size.width));
        const thumb = image.resize({
          width: Math.max(1, Math.round(size.width * ratio)),
          height: Math.max(1, Math.round(size.height * ratio)),
          quality: 'good'
        });
        thumbName = `${id}-thumb.jpg`;
        await fsp.writeFile(path.join(autoclipThumbsDir, thumbName), thumb.toJPEG(80));
      }
    } catch {
      thumbName = null;
    }
  }
  const item = {
    id,
    fileName: saved.fileName,
    thumbName,
    title,
    createdAt: new Date().toISOString(),
    durationMs: duration,
    eventType: String(metadata.eventType || 'manual').slice(0, 32),
    eventLabel: String(metadata.eventLabel || 'Highlight').trim().slice(0, 60),
    trigger: ['audio', 'loud', 'manual', 'custom'].includes(metadata.trigger) ? metadata.trigger : 'manual',
    confidence: Math.max(1, Math.min(5, Math.round(Number(metadata.confidence) || 3))),
    eventOffsetMs: Math.max(0, Math.round(Number(metadata.eventOffsetMs) || 0)),
    beforeMs: Math.max(0, Math.round(Number(metadata.beforeMs) || 0)),
    afterMs: Math.max(0, Math.round(Number(metadata.afterMs) || 0)),
    game: String(metadata.game || '').trim().slice(0, 60),
    tags: Array.isArray(metadata.tags)
      ? metadata.tags.slice(0, 12).map((tag) => String(tag).trim().slice(0, 32)).filter(Boolean)
      : [],
    favorite: false,
    width: Math.max(0, Math.round(Number(metadata.width) || 0)),
    height: Math.max(0, Math.round(Number(metadata.height) || 0)),
    bytes: buffer.length,
    sessionId: String(metadata.sessionId || '').slice(0, 64)
  };
  autoclips.items.unshift(item);
  await writeJson(autoclipFile, autoclips);
  return decorateAutoClip(item);
}

async function updateAutoClip(id, patch = {}) {
  const item = autoclips.items.find((entry) => entry.id === id);
  if (!item) throw new Error('That AutoClip no longer exists.');
  if (patch.title != null) item.title = String(patch.title).trim().slice(0, 120) || item.title;
  if (patch.eventLabel != null) item.eventLabel = String(patch.eventLabel).trim().slice(0, 60) || item.eventLabel;
  if (patch.game != null) item.game = String(patch.game).trim().slice(0, 60);
  if (Array.isArray(patch.tags)) {
    item.tags = patch.tags.slice(0, 12).map((tag) => String(tag).trim().slice(0, 32)).filter(Boolean);
  }
  if (patch.favorite != null) item.favorite = Boolean(patch.favorite);
  item.updatedAt = new Date().toISOString();
  await writeJson(autoclipFile, autoclips);
  return decorateAutoClip(item);
}

async function removeAutoClip(id) {
  const item = autoclips.items.find((entry) => entry.id === id);
  if (!item) return false;
  autoclips.items = autoclips.items.filter((entry) => entry.id !== id);
  await fsp.rm(path.join(recordingsDir, item.fileName), { force: true }).catch(() => {});
  if (item.thumbName) await fsp.rm(path.join(autoclipThumbsDir, item.thumbName), { force: true }).catch(() => {});
  await writeJson(autoclipFile, autoclips);
  return true;
}

function notifyAutoMark() {
  if (!autoClipActive) {
    if (Notification.isSupported()) {
      new Notification({
        title: 'AutoClip is off',
        body: 'Open AutoClip, start the watcher, then mark a highlight from anywhere.'
      }).show();
    }
    return;
  }
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('autoclip:mark-request');
  }
}

function notifyClipShortcut(seconds) {
  if (!clipBufferActive) {
    if (Notification.isSupported()) {
      new Notification({
        title: 'Instant replay is off',
        body: 'Open SnapX Pro, choose Record → Replay, and start the buffer first.'
      }).show();
    }
    return;
  }
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('recording:clip-request', { seconds });
  }
}

function registerShortcuts() {
  globalShortcut.unregisterAll();
  const shortcuts = settings.shortcuts || {};
  const actions = {
    region: () => triggerShortcutCapture('region'),
    full: () => triggerShortcutCapture('full'),
    window: () => triggerShortcutCapture('window'),
    toolbar: () => toggleFloatingToolbar(),
    clip10: () => notifyClipShortcut(10),
    clip30: () => notifyClipShortcut(30),
    autoMark: () => notifyAutoMark()
  };
  for (const [name, accelerator] of Object.entries(shortcuts)) {
    if (!accelerator || !actions[name]) continue;
    try {
      globalShortcut.register(accelerator, actions[name]);
    } catch {
      /* invalid or reserved accelerator */
    }
  }
  if (overlaySession) registerOverlayShortcuts();
}

function triggerShortcutCapture(mode) {
  if (focusCaptureOverlay(true)) return;
  showMainWindow();
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('shortcut:capture', mode);
  }
}

function createToolbarWindow(showWhenReady = false) {
  if (toolbarWindow && !toolbarWindow.isDestroyed()) {
    if (showWhenReady) {
      toolbarWindow.show();
      toolbarWindow.focus();
    }
    return;
  }
  const primary = screen.getPrimaryDisplay();
  const width = 486;
  const height = 82;
  toolbarWindow = new BrowserWindow({
    width,
    height,
    x: Math.round(primary.bounds.x + (primary.bounds.width - width) / 2),
    y: Math.round(primary.bounds.y + primary.bounds.height - height - 54),
    show: false,
    frame: false,
    transparent: true,
    backgroundColor: '#00000000',
    resizable: false,
    movable: true,
    minimizable: false,
    maximizable: false,
    fullscreenable: false,
    skipTaskbar: true,
    alwaysOnTop: true,
    hasShadow: false,
    title: 'SnapX Toolbar',
    webPreferences: {
      preload: path.join(__dirname, 'toolbar-preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false
    }
  });
  toolbarWindow.setAlwaysOnTop(true, 'floating');
  toolbarWindow.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  toolbarWindow.loadFile(path.join(__dirname, 'toolbar.html'));
  toolbarWindow.once('ready-to-show', () => {
    if (showWhenReady) toolbarWindow.showInactive();
  });
  toolbarWindow.on('closed', () => {
    toolbarWindow = null;
    if (settings.floatingToolbar) {
      settings.floatingToolbar = false;
      writeJson(settingsFile, settings).catch(() => {});
    }
  });
}

function toggleFloatingToolbar(force) {
  const shouldShow = typeof force === 'boolean' ? force : !(toolbarWindow && toolbarWindow.isVisible());
  settings.floatingToolbar = shouldShow;
  writeJson(settingsFile, settings).catch(() => {});
  if (shouldShow) {
    if (!toolbarWindow || toolbarWindow.isDestroyed()) createToolbarWindow(true);
    else {
      toolbarWindow.showInactive();
      toolbarWindow.setAlwaysOnTop(true, 'floating');
    }
  } else if (toolbarWindow && !toolbarWindow.isDestroyed()) {
    toolbarWindow.hide();
  }
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('settings:changed', publicSettings());
  }
  return shouldShow;
}

function closeScrollWindow(restoreMain = true) {
  const hadSession = Boolean(scrollSession);
  scrollSession = null;
  if (scrollWindow && !scrollWindow.isDestroyed()) {
    const win = scrollWindow;
    scrollWindow = null;
    win.close();
  }
  scrollWindow = null;
  if (restoreMain && hadSession) showMainWindow();
}

function createScrollWindow() {
  if (scrollWindow && !scrollWindow.isDestroyed()) return scrollWindow;
  const primary = screen.getPrimaryDisplay();
  const width = 392;
  const height = 248;
  scrollWindow = new BrowserWindow({
    width,
    height,
    x: Math.round(primary.bounds.x + primary.bounds.width - width - 28),
    y: Math.round(primary.bounds.y + primary.bounds.height - height - 64),
    show: false,
    frame: false,
    transparent: true,
    backgroundColor: '#00000000',
    resizable: false,
    movable: true,
    minimizable: false,
    maximizable: false,
    fullscreenable: false,
    skipTaskbar: true,
    alwaysOnTop: true,
    hasShadow: false,
    title: 'SnapX Scrolling Capture',
    webPreferences: {
      preload: path.join(__dirname, 'scroll-preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false
    }
  });
  scrollWindow.setAlwaysOnTop(true, 'floating');
  scrollWindow.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  scrollWindow.loadFile(path.join(__dirname, 'scroll.html'));
  scrollWindow.once('ready-to-show', () => {
    if (!scrollWindow || scrollWindow.isDestroyed()) return;
    scrollWindow.showInactive();
    scrollWindow.setAlwaysOnTop(true, 'floating');
    scrollWindow.webContents.send('scroll:init', {
      sourceName: scrollSession?.sourceName || 'Selected window',
      sourceId: scrollSession?.sourceId || null,
      frameLimit: scrollSession?.frameLimit || 30,
      maxHeight: scrollSession?.maxHeight || 20000
    });
  });
  const win = scrollWindow;
  win.on('closed', () => {
    if (scrollWindow !== win) return;
    const wasActive = Boolean(scrollSession);
    scrollWindow = null;
    scrollSession = null;
    if (wasActive) showMainWindow();
  });
  return scrollWindow;
}

function startScrollSession(payload = {}) {
  const sourceId = String(payload.sourceId || '');
  if (!sourceId) throw new Error('Choose a window to scroll-capture first.');
  closeScrollWindow(false);
  scrollSession = {
    sourceId,
    sourceName: String(payload.sourceName || 'Window').slice(0, 120),
    startedAt: Date.now(),
    frames: 0,
    frameLimit: 30,
    maxHeight: 20000
  };
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.hide();
  }
  createScrollWindow();
  return { sourceName: scrollSession.sourceName };
}

async function captureScrollFrame() {
  if (!scrollSession) throw new Error('The scrolling session is no longer active.');
  const shot = await captureSource(scrollSession.sourceId, false);
  scrollSession.frames += 1;
  return shot;
}

async function saveScrollCapture(payload = {}) {
  if (!scrollSession) throw new Error('The scrolling session is no longer active.');
  const parsed = parseDataUrl(payload.dataUrl);
  if (parsed.mime !== 'image/png') throw new Error('Stitched scrolling captures must be PNG images.');
  const width = Math.max(1, Math.round(Number(payload.width) || 0));
  const height = Math.max(1, Math.round(Number(payload.height) || 0));
  const title = String(payload.title || `${scrollSession.sourceName} — scrolling capture`).slice(0, 120);
  const item = await addGalleryItem({
    dataUrl: payload.dataUrl,
    title,
    width,
    height,
    source: 'scrolling',
    tags: ['scrolling', 'long capture', 'stitched']
  });
  const session = { ...scrollSession };
  closeScrollWindow(true);
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('scroll:completed', { item, frames: session.frames, session });
  }
  return item;
}

function createTray() {
  const iconPath = path.join(__dirname, '..', 'src', 'assets', 'app-icon.png');
  if (!fs.existsSync(iconPath)) return;
  try {
    const icon = nativeImage.createFromPath(iconPath).resize({ width: 22, height: 22 });
    tray = new Tray(icon);
    tray.setToolTip('SnapX Pro — Capture everything. Miss nothing.');
    const menu = Menu.buildFromTemplate([
      { label: 'Open SnapX Pro', click: showMainWindow },
      { type: 'separator' },
      { label: 'Region capture', accelerator: settings.shortcuts?.region, click: () => triggerShortcutCapture('region') },
      { label: 'Full display', accelerator: settings.shortcuts?.full, click: () => triggerShortcutCapture('full') },
      { label: 'Window capture', accelerator: settings.shortcuts?.window, click: () => triggerShortcutCapture('window') },
      { type: 'separator' },
      {
        label: 'Floating capture toolbar',
        type: 'checkbox',
        checked: Boolean(settings.floatingToolbar),
        click: () => toggleFloatingToolbar()
      },
      { type: 'separator' },
      { label: 'Quit SnapX Pro', click: () => { quitting = true; app.quit(); } }
    ]);
    tray.setContextMenu(menu);
    tray.on('double-click', showMainWindow);
    tray.on('click', () => {
      if (isWin) showMainWindow();
    });
  } catch {
    tray = null;
  }
}

function setupApplicationMenu() {
  if (!isMac) {
    Menu.setApplicationMenu(null);
    return;
  }
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    {
      label: 'SnapX Pro',
      submenu: [
        { role: 'about' },
        { type: 'separator' },
        { label: 'Settings…', accelerator: 'Command+,', click: () => { showMainWindow(); mainWindow.webContents.send('navigate', 'settings'); } },
        { type: 'separator' },
        { role: 'hide' },
        { role: 'hideOthers' },
        { role: 'unhide' },
        { type: 'separator' },
        { role: 'quit' }
      ]
    },
    { role: 'editMenu' },
    {
      label: 'Capture',
      submenu: [
        { label: 'Region capture', accelerator: 'Command+Shift+1', click: () => triggerShortcutCapture('region') },
        { label: 'Full display', accelerator: 'Command+Shift+2', click: () => triggerShortcutCapture('full') },
        { label: 'Window capture', accelerator: 'Command+Shift+3', click: () => triggerShortcutCapture('window') }
      ]
    },
    { role: 'viewMenu' },
    { role: 'windowMenu' }
  ]));
}

// ── Password vault ───────────────────────────────────────────────────
function vaultFileExists() {
  return Boolean(vaultFile && fs.existsSync(vaultFile));
}

function validateMasterPassword(password) {
  const value = String(password ?? '');
  if (value.length < 10) throw new Error('Use a master password with at least 10 characters.');
  if (value.length > 1024) throw new Error('Keep the master password under 1,024 characters.');
  return value;
}

function decodeVaultBuffer(value, label, expectedLength = 0) {
  if (typeof value !== 'string' || !value) {
    throw new Error('The vault file is damaged or unsupported.');
  }
  let buffer;
  try {
    buffer = Buffer.from(value, 'base64');
  } catch {
    throw new Error('The vault file is damaged or unsupported.');
  }
  if (!buffer.length || (expectedLength && buffer.length !== expectedLength)) {
    throw new Error(`The vault ${label} is invalid.`);
  }
  return buffer;
}

function readVaultEnvelope() {
  let raw;
  try {
    raw = JSON.parse(fs.readFileSync(vaultFile, 'utf8'));
  } catch {
    throw new Error('The vault file is missing or damaged.');
  }
  if (!raw || raw.version !== VAULT_VERSION || raw.kdf !== 'scrypt' || raw.cipher !== 'aes-256-gcm') {
    throw new Error('This vault uses an unsupported format.');
  }
  const N = Number(raw.N);
  const r = Number(raw.r);
  const p = Number(raw.p);
  if (!Number.isInteger(N) || N < 16384 || N > 262144 || (N & (N - 1)) !== 0
    || !Number.isInteger(r) || r < 1 || r > 16
    || !Number.isInteger(p) || p < 1 || p > 4) {
    throw new Error('The vault key settings are invalid.');
  }
  return {
    version: VAULT_VERSION,
    kdf: 'scrypt',
    cipher: 'aes-256-gcm',
    N,
    r,
    p,
    saltBuffer: decodeVaultBuffer(raw.salt, 'salt', 16),
    ivBuffer: decodeVaultBuffer(raw.iv, 'initialization vector', 12),
    tagBuffer: decodeVaultBuffer(raw.tag, 'authentication tag', 16),
    dataBuffer: decodeVaultBuffer(raw.data, 'ciphertext')
  };
}

function deriveVaultKey(password, salt, params = VAULT_SCRYPT) {
  return new Promise((resolve, reject) => {
    crypto.scrypt(String(password), salt, 32, {
      N: params.N,
      r: params.r,
      p: params.p,
      maxmem: VAULT_SCRYPT.maxmem
    }, (error, key) => {
      if (error) reject(error);
      else resolve(key);
    });
  });
}

function encryptVaultData(data, key, salt) {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  cipher.setAAD(VAULT_AAD);
  const plaintext = Buffer.from(JSON.stringify(data), 'utf8');
  let ciphertext;
  try {
    ciphertext = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  } finally {
    plaintext.fill(0);
  }
  return {
    version: VAULT_VERSION,
    kdf: 'scrypt',
    cipher: 'aes-256-gcm',
    N: VAULT_SCRYPT.N,
    r: VAULT_SCRYPT.r,
    p: VAULT_SCRYPT.p,
    salt: salt.toString('base64'),
    iv: iv.toString('base64'),
    tag: cipher.getAuthTag().toString('base64'),
    data: ciphertext.toString('base64'),
    updatedAt: new Date().toISOString()
  };
}

async function writeVaultEnvelope(envelope) {
  await writeJson(vaultFile, envelope);
  if (!isWin) {
    await fsp.chmod(vaultFile, 0o600).catch(() => {});
  }
}

function vaultSecretStorageAvailable() {
  try {
    if (!safeStorage.isEncryptionAvailable()) return false;
    if (process.platform === 'linux') {
      const backend = safeStorage.getSelectedStorageBackend?.();
      if (backend === 'basic_text' || backend === 'unknown') return false;
    }
    return true;
  } catch {
    return false;
  }
}

function vaultRememberExists() {
  return Boolean(vaultRememberFile && fs.existsSync(vaultRememberFile));
}

function readVaultRemember() {
  if (!vaultRememberExists()) return null;
  try {
    const raw = JSON.parse(fs.readFileSync(vaultRememberFile, 'utf8'));
    if (!raw || raw.version !== 1 || raw.protection !== 'safeStorage'
      || typeof raw.key !== 'string' || !raw.key
      || typeof raw.salt !== 'string' || !raw.salt) {
      return null;
    }
    return raw;
  } catch {
    return null;
  }
}

async function writeVaultRemember(key, salt) {
  if (!vaultSecretStorageAvailable()) return false;
  const encrypted = safeStorage.encryptString(key.toString('base64'));
  await writeJson(vaultRememberFile, {
    version: 1,
    protection: 'safeStorage',
    key: encrypted.toString('base64'),
    salt: salt.toString('base64'),
    updatedAt: new Date().toISOString()
  });
  if (!isWin) await fsp.chmod(vaultRememberFile, 0o600).catch(() => {});
  return true;
}

async function clearVaultRemember() {
  if (vaultRememberFile && fs.existsSync(vaultRememberFile)) {
    await fsp.rm(vaultRememberFile, { force: true }).catch(() => {});
  }
  vaultState.remembered = false;
}

function updateRememberPreference(remember) {
  const next = Boolean(remember);
  if (settings.vault?.rememberDevice === next) return;
  settings.vault = { ...(settings.vault || {}), rememberDevice: next };
  writeJson(settingsFile, settings).catch(() => {});
}

function readVaultRememberOption(options) {
  if (options && typeof options === 'object' && Object.prototype.hasOwnProperty.call(options, 'remember')) {
    return Boolean(options.remember);
  }
  return settings.vault?.rememberDevice !== false;
}

async function persistRememberedSession(key, salt, remember) {
  const wanted = Boolean(remember);
  updateRememberPreference(wanted);
  if (!wanted) {
    await clearVaultRemember();
    return false;
  }
  try {
    if (await writeVaultRemember(key, salt)) return true;
  } catch {
    /* fall through to clearing stale saved login */
  }
  await clearVaultRemember();
  return false;
}

function decryptVaultData(envelope, key) {
  let plaintext;
  try {
    const decipher = crypto.createDecipheriv('aes-256-gcm', key, envelope.ivBuffer);
    decipher.setAAD(VAULT_AAD);
    decipher.setAuthTag(envelope.tagBuffer);
    plaintext = Buffer.concat([decipher.update(envelope.dataBuffer), decipher.final()]);
  } catch {
    throw new Error('Incorrect master password.');
  }
  try {
    let data;
    try {
      data = JSON.parse(plaintext.toString('utf8'));
    } catch {
      throw new Error('The vault file is damaged or unsupported.');
    }
    if (!data || typeof data !== 'object' || !Array.isArray(data.entries)) {
      throw new Error('The vault file is damaged or unsupported.');
    }
    return data;
  } finally {
    plaintext.fill(0);
  }
}

async function decryptVaultEnvelope(envelope, password) {
  const key = await deriveVaultKey(password, envelope.saltBuffer, envelope);
  try {
    const data = decryptVaultData(envelope, key);
    return { key, data };
  } catch (error) {
    key.fill(0);
    throw error;
  }
}

function decryptRememberedKey(payload) {
  try {
    const encoded = safeStorage.decryptString(Buffer.from(payload.key, 'base64'));
    const key = Buffer.from(encoded, 'base64');
    if (key.length !== 32) {
      key.fill(0);
      return null;
    }
    return key;
  } catch {
    return null;
  }
}

async function restoreRememberedVault() {
  if (!vaultFileExists()) {
    await clearVaultRemember();
    return false;
  }
  if (!vaultRememberExists()) return false;
  if (!vaultSecretStorageAvailable()) return false;
  let key = null;
  try {
    const envelope = readVaultEnvelope();
    const remembered = readVaultRemember();
    if (!remembered || remembered.salt !== envelope.saltBuffer.toString('base64')) {
      throw new Error('Saved login does not match this vault.');
    }
    key = decryptRememberedKey(remembered);
    if (!key) throw new Error('Saved login could not be read.');
    const data = decryptVaultData(envelope, key);
    const restoredKey = key;
    key = null;
    setVaultSession(restoredKey, data, envelope.saltBuffer, { remembered: true });
    vaultState.failures = 0;
    vaultState.blockedUntil = 0;
    return true;
  } catch {
    if (key) key.fill(0);
    await clearVaultRemember();
    return false;
  }
}

async function setVaultRemember(enabled) {
  requireVaultSession();
  const remember = Boolean(enabled);
  updateRememberPreference(remember);
  if (remember) {
    if (!vaultSecretStorageAvailable()) {
      throw new Error('Secure storage is not available on this device.');
    }
    let saved = false;
    try {
      saved = await writeVaultRemember(vaultState.key, vaultState.salt);
    } catch {
      saved = false;
    }
    if (!saved) throw new Error('Could not save the login in secure storage.');
    vaultState.remembered = true;
    if (vaultState.timer) {
      clearTimeout(vaultState.timer);
      vaultState.timer = null;
    }
  } else {
    await clearVaultRemember();
    scheduleVaultAutoLock();
  }
  return vaultStatusPayload();
}

function scheduleVaultAutoLock() {
  if (vaultState.timer) {
    clearTimeout(vaultState.timer);
    vaultState.timer = null;
  }
  if (!vaultState.key || !vaultState.data || vaultState.remembered) return;
  vaultState.timer = setTimeout(() => clearVaultSession('idle'), VAULT_AUTO_LOCK_MS);
  vaultState.timer.unref?.();
}

function clearVaultSession(reason = 'manual', notify = true) {
  const wasUnlocked = Boolean(vaultState.key || vaultState.data);
  if (vaultState.timer) {
    clearTimeout(vaultState.timer);
    vaultState.timer = null;
  }
  if (vaultState.key) vaultState.key.fill(0);
  vaultState.key = null;
  vaultState.data = null;
  vaultState.salt = null;
  vaultState.remembered = false;
  if (notify && wasUnlocked && mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('vault:locked', { reason });
  }
  return wasUnlocked;
}

function setVaultSession(key, data, salt, options = {}) {
  if (vaultState.key && vaultState.key !== key) vaultState.key.fill(0);
  vaultState.key = key;
  vaultState.data = data;
  vaultState.salt = salt;
  vaultState.remembered = Boolean(options.remembered);
  scheduleVaultAutoLock();
}

function touchVaultSession() {
  if (vaultState.key && vaultState.data && !vaultState.remembered) scheduleVaultAutoLock();
}

function vaultStatusPayload() {
  const exists = vaultFileExists();
  let updatedAt = null;
  let bytes = 0;
  if (exists) {
    try {
      const stat = fs.statSync(vaultFile);
      updatedAt = stat.mtime.toISOString();
      bytes = stat.size;
    } catch {
      /* ignore */
    }
  }
  return {
    exists,
    unlocked: Boolean(vaultState.key && vaultState.data),
    remembered: Boolean(vaultState.key && vaultState.data && vaultState.remembered),
    rememberAvailable: vaultSecretStorageAvailable(),
    rememberDevice: settings.vault?.rememberDevice !== false,
    autoLockSeconds: Math.round(VAULT_AUTO_LOCK_MS / 1000),
    entryCount: vaultState.data ? vaultState.data.entries.length : null,
    updatedAt,
    bytes
  };
}

function vaultSessionPayload() {
  return {
    ...vaultStatusPayload(),
    vaultUpdatedAt: vaultState.data?.updatedAt || null,
    entries: vaultState.data
      ? vaultState.data.entries.map((entry) => ({ ...entry }))
      : []
  };
}

function requireVaultSession() {
  if (!vaultState.key || !vaultState.data) throw new Error('Unlock the vault first.');
  touchVaultSession();
  return vaultState.data;
}

function normalizeVaultEntry(payload = {}, existing = null) {
  const now = new Date().toISOString();
  const title = String(payload.title ?? existing?.title ?? '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 120);
  if (!title) throw new Error('Give this credential a title.');
  const username = String(payload.username ?? existing?.username ?? '').trim().slice(0, 320);
  const password = String(payload.password ?? existing?.password ?? '').slice(0, 2048);
  let url = String(payload.url ?? existing?.url ?? '').trim().slice(0, 2048);
  if (url && !/^[a-z][a-z0-9+.-]*:/i.test(url)) url = `https://${url}`;
  const notes = String(payload.notes ?? existing?.notes ?? '').slice(0, 10000);
  const requestedCategory = String(payload.category ?? existing?.category ?? 'login');
  const category = VAULT_CATEGORIES.has(requestedCategory) ? requestedCategory : 'login';
  const favorite = Boolean(payload.favorite ?? existing?.favorite);
  const passwordChanged = !existing || existing.password !== password;
  return {
    id: existing?.id || `cred-${crypto.randomUUID()}`,
    title,
    username,
    password,
    url,
    notes,
    category,
    favorite,
    createdAt: existing?.createdAt || now,
    updatedAt: now,
    passwordUpdatedAt: passwordChanged ? now : (existing.passwordUpdatedAt || existing.updatedAt || now),
    lastUsedAt: existing?.lastUsedAt || null
  };
}

async function createVault(password, options = {}) {
  if (vaultFileExists()) throw new Error('A vault already exists on this device.');
  const masterPassword = validateMasterPassword(password);
  const salt = crypto.randomBytes(16);
  const key = await deriveVaultKey(masterPassword, salt, VAULT_SCRYPT);
  const now = new Date().toISOString();
  const data = { version: 1, entries: [], createdAt: now, updatedAt: now };
  try {
    await writeVaultEnvelope(encryptVaultData(data, key, salt));
    const remembered = await persistRememberedSession(key, salt, readVaultRememberOption(options));
    setVaultSession(key, data, salt, { remembered });
  } catch (error) {
    key.fill(0);
    throw error;
  }
  vaultState.failures = 0;
  vaultState.blockedUntil = 0;
  return vaultSessionPayload();
}

async function unlockVault(password, options = {}) {
  if (!vaultFileExists()) throw new Error('No vault exists yet.');
  const value = String(password ?? '');
  if (!value) throw new Error('Enter your master password.');
  const now = Date.now();
  if (vaultState.blockedUntil > now) {
    const seconds = Math.ceil((vaultState.blockedUntil - now) / 1000);
    throw new Error(`Too many attempts. Try again in ${seconds} second${seconds === 1 ? '' : 's'}.`);
  }
  const envelope = readVaultEnvelope();
  try {
    const { key, data } = await decryptVaultEnvelope(envelope, value);
    vaultState.failures = 0;
    vaultState.blockedUntil = 0;
    const remembered = await persistRememberedSession(key, envelope.saltBuffer, readVaultRememberOption(options));
    setVaultSession(key, data, envelope.saltBuffer, { remembered });
    return vaultSessionPayload();
  } catch (error) {
    vaultState.failures += 1;
    if (vaultState.failures >= 5) {
      vaultState.failures = 0;
      vaultState.blockedUntil = Date.now() + 30 * 1000;
      throw new Error('Too many attempts. Try again in 30 seconds.');
    }
    throw error;
  }
}

async function saveVaultEntry(payload = {}) {
  const data = requireVaultSession();
  const entries = data.entries.slice();
  const requestedId = payload.id ? String(payload.id) : '';
  const index = requestedId ? entries.findIndex((entry) => entry.id === requestedId) : -1;
  if (requestedId && index < 0) throw new Error('That credential no longer exists.');
  if (index < 0 && entries.length >= VAULT_MAX_ENTRIES) {
    throw new Error(`This vault is limited to ${VAULT_MAX_ENTRIES} credentials.`);
  }
  const entry = normalizeVaultEntry(payload, index >= 0 ? entries[index] : null);
  if (index >= 0) entries[index] = entry;
  else entries.unshift(entry);
  const nextData = { ...data, entries, updatedAt: new Date().toISOString() };
  await writeVaultEnvelope(encryptVaultData(nextData, vaultState.key, vaultState.salt));
  vaultState.data = nextData;
  scheduleVaultAutoLock();
  return entry;
}

async function deleteVaultEntry(id) {
  const data = requireVaultSession();
  const entries = data.entries.filter((entry) => entry.id !== id);
  if (entries.length === data.entries.length) throw new Error('That credential no longer exists.');
  const nextData = { ...data, entries, updatedAt: new Date().toISOString() };
  await writeVaultEnvelope(encryptVaultData(nextData, vaultState.key, vaultState.salt));
  vaultState.data = nextData;
  scheduleVaultAutoLock();
  return true;
}

async function markVaultEntryUsed(id) {
  const data = requireVaultSession();
  const index = data.entries.findIndex((entry) => entry.id === id);
  if (index < 0) throw new Error('That credential no longer exists.');
  const now = new Date().toISOString();
  const entries = data.entries.slice();
  entries[index] = { ...entries[index], lastUsedAt: now };
  const nextData = { ...data, entries };
  await writeVaultEnvelope(encryptVaultData(nextData, vaultState.key, vaultState.salt));
  vaultState.data = nextData;
  scheduleVaultAutoLock();
  return entries[index];
}

async function changeVaultMasterPassword(currentPassword, nextPassword) {
  const envelope = readVaultEnvelope();
  let decrypted;
  try {
    decrypted = await decryptVaultEnvelope(envelope, currentPassword);
  } catch {
    throw new Error('Current master password is incorrect.');
  }
  const masterPassword = validateMasterPassword(nextPassword);
  const salt = crypto.randomBytes(16);
  const key = await deriveVaultKey(masterPassword, salt, VAULT_SCRYPT);
  const wasRemembered = Boolean(vaultState.remembered);
  try {
    const nextData = { ...decrypted.data, updatedAt: new Date().toISOString() };
    await writeVaultEnvelope(encryptVaultData(nextData, key, salt));
    let remembered = false;
    if (wasRemembered) {
      try {
        remembered = await writeVaultRemember(key, salt);
      } catch {
        remembered = false;
      }
    }
    if (!remembered) await clearVaultRemember();
    decrypted.key.fill(0);
    setVaultSession(key, nextData, salt, { remembered });
  } catch (error) {
    key.fill(0);
    throw error;
  }
  return vaultStatusPayload();
}

async function resetVault(confirmation) {
  if (String(confirmation || '') !== 'DELETE') {
    throw new Error('Type DELETE to confirm resetting the vault.');
  }
  clearVaultSession('reset', false);
  await clearVaultRemember();
  if (vaultFileExists()) await fsp.rm(vaultFile, { force: true });
  vaultState.failures = 0;
  vaultState.blockedUntil = 0;
  return vaultStatusPayload();
}

// ── File manager ────────────────────────────────────────────────────
function safeSystemPath(name) {
  try {
    const value = app.getPath(name);
    return value && fs.existsSync(value) ? value : '';
  } catch {
    return '';
  }
}

function fileRootDefinitions() {
  const roots = [
    { id: 'library', name: 'SnapX library', path: galleryDir, kind: 'snapx', icon: 'gallery', group: 'snapx' },
    { id: 'recordings', name: 'Recordings', path: recordingsDir, kind: 'snapx', icon: 'video', group: 'snapx' }
  ];
  const systemRoots = [
    ['desktop', 'Desktop', 'desktop', 'monitor'],
    ['documents', 'Documents', 'documents', 'file'],
    ['downloads', 'Downloads', 'downloads', 'download'],
    ['pictures', 'Pictures', 'pictures', 'image'],
    ['videos', 'Videos', 'videos', 'video']
  ];
  for (const [id, name, pathName, icon] of systemRoots) {
    const rootPath = safeSystemPath(pathName);
    if (rootPath) roots.push({ id, name, path: rootPath, kind: 'folder', icon, group: 'system' });
  }
  for (const root of pickedFileRoots.values()) roots.push({ ...root });
  return roots;
}

function findFileRoot(rootId) {
  const id = String(rootId || '');
  return fileRootDefinitions().find((root) => root.id === id) || null;
}

function publicFileRoot(root) {
  return {
    id: root.id,
    name: root.name,
    path: root.path,
    kind: root.kind,
    icon: root.icon,
    group: root.group,
    removable: root.group === 'picked'
  };
}

function pathInside(parent, target) {
  const relative = path.relative(parent, target);
  return relative === ''
    || (relative !== '..' && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative));
}

function validateFileName(name) {
  const value = String(name ?? '').trim();
  if (!value) throw new Error('Enter a name.');
  if (value.length > 255) throw new Error('Keep the name under 255 characters.');
  if (value === '.' || value === '..' || /[\\/:*?"<>|\0]/.test(value)) {
    throw new Error('That name contains characters the file system does not allow.');
  }
  if (isWin) {
    if (/[. ]$/.test(value)) throw new Error('Windows names cannot end with a dot or space.');
    if (/^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\..*)?$/i.test(value)) {
      throw new Error('That is a reserved Windows file name.');
    }
  }
  return value;
}

async function resolveFileLocation(rootId, relativePath = '') {
  const root = findFileRoot(rootId);
  if (!root) throw new Error('That folder is no longer available.');
  const raw = String(relativePath ?? '');
  if (raw.includes('\0')) throw new Error('Invalid path.');
  const normalized = raw.replace(/\\/g, '/');
  if (normalized.startsWith('/') || /^[a-zA-Z]:/.test(normalized)) {
    throw new Error('Use a path inside the selected folder.');
  }
  const segments = normalized.split('/').filter(Boolean);
  if (segments.some((segment) => segment === '.' || segment === '..')) {
    throw new Error('Path traversal is not allowed.');
  }
  let rootReal;
  try {
    rootReal = await fsp.realpath(root.path);
  } catch {
    throw new Error('That folder is no longer available.');
  }
  const target = path.resolve(rootReal, ...segments);
  if (!pathInside(rootReal, target)) throw new Error('That path is outside the selected folder.');
  let targetReal = null;
  try {
    targetReal = await fsp.realpath(target);
  } catch {
    targetReal = null;
  }
  if (targetReal) {
    if (!pathInside(rootReal, targetReal)) throw new Error('That path is outside the selected folder.');
  } else {
    const parentReal = await fsp.realpath(path.dirname(target)).catch(() => null);
    if (!parentReal || !pathInside(rootReal, parentReal)) {
      throw new Error('That path is outside the selected folder.');
    }
  }
  return {
    root,
    absolute: target,
    real: targetReal,
    rootReal,
    rel: segments.join('/')
  };
}

function fileKindFor(name, isDirectory) {
  if (isDirectory) return 'folder';
  const ext = path.extname(name).toLowerCase();
  if (FILE_IMAGE_EXTENSIONS.has(ext)) return 'image';
  if (FILE_VIDEO_EXTENSIONS.has(ext)) return 'video';
  if (FILE_AUDIO_EXTENSIONS.has(ext)) return 'audio';
  if (FILE_CODE_EXTENSIONS.has(ext)) return 'code';
  if (FILE_ARCHIVE_EXTENSIONS.has(ext)) return 'archive';
  if (FILE_DOCUMENT_EXTENSIONS.has(ext)) return 'document';
  return 'file';
}

function fileMimeFor(name) {
  return FILE_MIME_TYPES[path.extname(name).toLowerCase()] || 'application/octet-stream';
}

async function listManagedDirectory(rootId, relativePath = '') {
  const location = await resolveFileLocation(rootId, relativePath);
  const stats = await fsp.stat(location.absolute).catch(() => null);
  if (!stats || !stats.isDirectory()) throw new Error('That folder could not be opened.');
  const dirents = await fsp.readdir(location.absolute, { withFileTypes: true });
  const entries = [];
  for (const dirent of dirents) {
    const entryPath = path.join(location.absolute, dirent.name);
    let stat = await fsp.stat(entryPath).catch(() => null);
    if (!stat) stat = await fsp.lstat(entryPath).catch(() => null);
    const isDirectory = Boolean(stat?.isDirectory());
    const extension = isDirectory ? '' : path.extname(dirent.name).toLowerCase();
    const restricted = dirent.isSymbolicLink()
      ? !(await fsp.realpath(entryPath).then((real) => pathInside(location.rootReal, real)).catch(() => false))
      : false;
    entries.push({
      name: dirent.name,
      relative: [location.rel, dirent.name].filter(Boolean).join('/'),
      kind: fileKindFor(dirent.name, isDirectory),
      extension: extension.replace(/^\./, ''),
      isDirectory,
      isSymlink: dirent.isSymbolicLink(),
      restricted,
      hidden: dirent.name.startsWith('.'),
      size: isDirectory ? 0 : Number(stat?.size) || 0,
      mtime: stat?.mtime ? stat.mtime.toISOString() : null
    });
  }
  entries.sort((left, right) => {
    if (left.isDirectory !== right.isDirectory) return left.isDirectory ? -1 : 1;
    return left.name.localeCompare(right.name, undefined, { numeric: true, sensitivity: 'base' });
  });
  const totalSize = entries.reduce((sum, entry) => sum + entry.size, 0);
  return {
    root: publicFileRoot(location.root),
    path: location.rel,
    parent: location.rel.split('/').filter(Boolean).slice(0, -1).join('/'),
    entries: entries.slice(0, 5000),
    total: entries.length,
    totalSize,
    truncated: entries.length > 5000
  };
}

async function pickFileRoot() {
  const result = await dialog.showOpenDialog(mainWindow, {
    title: 'Choose a folder to manage in SnapX',
    defaultPath: app.getPath('pictures'),
    properties: ['openDirectory', 'createDirectory']
  });
  if (result.canceled || !result.filePaths[0]) return null;
  const folderPath = path.resolve(result.filePaths[0]);
  const id = `pick-${crypto.randomBytes(8).toString('hex')}`;
  const root = {
    id,
    name: path.basename(folderPath) || folderPath,
    path: folderPath,
    kind: 'picked',
    icon: 'folderOpen',
    group: 'picked'
  };
  pickedFileRoots.set(id, root);
  return publicFileRoot(root);
}

function forgetFileRoot(rootId) {
  return pickedFileRoots.delete(String(rootId || ''));
}

async function openManagedLocation(rootId, relativePath) {
  const location = await resolveFileLocation(rootId, relativePath);
  const result = await shell.openPath(location.absolute);
  if (result) throw new Error(result);
  return true;
}

async function revealManagedLocation(rootId, relativePath) {
  const location = await resolveFileLocation(rootId, relativePath);
  shell.showItemInFolder(location.absolute);
  return true;
}

async function syncGalleryAfterFileChange(filePath, nextPath = null) {
  if (!path.isAbsolute(filePath)) return;
  const galleryReal = await fsp.realpath(galleryDir).catch(() => path.resolve(galleryDir));
  const parent = path.resolve(path.dirname(filePath));
  if (parent !== galleryReal) return;
  const oldName = path.basename(filePath);
  const newName = nextPath ? path.basename(nextPath) : null;
  let changed = false;
  const nextItems = [];
  for (const item of gallery.items) {
    if (!newName && item.fileName === oldName) {
      changed = true;
      continue;
    }
    if (newName && item.fileName === oldName) {
      item.fileName = newName;
      changed = true;
    }
    if (item.thumbName === oldName) {
      item.thumbName = newName || null;
      changed = true;
    }
    if (Array.isArray(item.versions)) {
      const nextVersions = [];
      for (const version of item.versions) {
        if (!newName && version.fileName === oldName) {
          changed = true;
          continue;
        }
        if (newName && version.fileName === oldName) {
          version.fileName = newName;
          changed = true;
        }
        if (version.thumbName === oldName) {
          version.thumbName = newName || null;
          changed = true;
        }
        nextVersions.push(version);
      }
      if (nextVersions.length !== item.versions.length) item.versions = nextVersions;
    }
    nextItems.push(item);
  }
  gallery.items = nextItems;
  if (changed) await writeJson(galleryFile, gallery);
}

async function renameManagedLocation(rootId, relativePath, nextName) {
  const location = await resolveFileLocation(rootId, relativePath);
  if (!location.rel) throw new Error('The selected folder cannot be renamed here.');
  const name = validateFileName(nextName);
  const destination = path.join(path.dirname(location.absolute), name);
  if (!pathInside(location.rootReal, destination)) throw new Error('That path is outside the selected folder.');
  if (destination === location.absolute) return true;
  if (fs.existsSync(destination)) throw new Error('A file or folder with that name already exists.');
  await fsp.rename(location.absolute, destination);
  if (location.root.id === 'library') {
    await syncGalleryAfterFileChange(location.absolute, destination);
  }
  return true;
}

async function trashManagedLocation(rootId, relativePath) {
  const location = await resolveFileLocation(rootId, relativePath);
  if (!location.rel) throw new Error('The selected folder cannot be deleted here.');
  await shell.trashItem(location.absolute);
  if (location.root.id === 'library') {
    await syncGalleryAfterFileChange(location.absolute, null);
  }
  return true;
}

async function createManagedFolder(rootId, relativePath, folderName) {
  const location = await resolveFileLocation(rootId, relativePath);
  const stats = await fsp.stat(location.absolute).catch(() => null);
  if (!stats?.isDirectory()) throw new Error('Open a folder first.');
  const name = validateFileName(folderName);
  const target = path.join(location.absolute, name);
  if (!pathInside(location.rootReal, target)) throw new Error('That path is outside the selected folder.');
  await fsp.mkdir(target);
  return true;
}

async function serveFileWithRange(request, target, mime) {
  const stats = await fsp.stat(target).catch(() => null);
  if (!stats?.isFile()) return new Response('Not found', { status: 404 });
  const headers = new Headers({
    'Content-Type': mime,
    'Accept-Ranges': 'bytes',
    'Cache-Control': 'private, max-age=3600',
    'Access-Control-Allow-Origin': '*'
  });
  const range = request.headers.get('range');
  if (!range) {
    headers.set('Content-Length', String(stats.size));
    return new Response(Readable.toWeb(fs.createReadStream(target)), { headers });
  }
  const match = /^bytes=(\d*)-(\d*)$/.exec(range.trim());
  if (!match || (!match[1] && !match[2])) {
    return new Response('Range Not Satisfiable', {
      status: 416,
      headers: { 'Content-Range': `bytes */${stats.size}`, 'Accept-Ranges': 'bytes' }
    });
  }
  let start = match[1] ? Number(match[1]) : null;
  let end = match[2] ? Number(match[2]) : null;
  if (start == null) {
    const suffix = Math.max(0, end ?? 0);
    start = Math.max(0, stats.size - suffix);
    end = stats.size - 1;
  } else {
    end = end == null ? stats.size - 1 : Math.min(end, stats.size - 1);
  }
  if (!Number.isFinite(start) || !Number.isFinite(end) || start > end || start >= stats.size) {
    return new Response('Range Not Satisfiable', {
      status: 416,
      headers: { 'Content-Range': `bytes */${stats.size}`, 'Accept-Ranges': 'bytes' }
    });
  }
  headers.set('Content-Range', `bytes ${start}-${end}/${stats.size}`);
  headers.set('Content-Length', String(end - start + 1));
  return new Response(Readable.toWeb(fs.createReadStream(target, { start, end })), {
    status: 206,
    headers
  });
}

function setupProtocol() {
  protocol.handle('snapx', async (request) => {
    try {
      const url = new URL(request.url);
      if (url.host === 'fs') {
        const parts = url.pathname.replace(/^\//, '').split('/').filter(Boolean).map((part) => decodeURIComponent(part));
        const rootId = parts.shift() || '';
        const location = await resolveFileLocation(rootId, parts.join('/'));
        const stats = await fsp.stat(location.absolute).catch(() => null);
        if (!stats?.isFile()) return new Response('Not found', { status: 404 });
        const fileResponse = await net.fetch(pathToFileURL(location.absolute).toString());
        const headers = new Headers(fileResponse.headers);
        headers.set('Content-Type', fileMimeFor(location.absolute));
        headers.set('Cache-Control', 'private, max-age=300');
        headers.set('Access-Control-Allow-Origin', '*');
        return new Response(fileResponse.body, {
          status: fileResponse.status,
          statusText: fileResponse.statusText,
          headers
        });
      }
      if (url.host === 'capture') {
        const name = decodeURIComponent(url.pathname.replace(/^\//, ''));
        const target = path.resolve(galleryDir, name);
        if (path.dirname(target) !== path.resolve(galleryDir)) {
          return new Response('Forbidden', { status: 403 });
        }
        const data = await fsp.readFile(target);
        const ext = path.extname(target).toLowerCase();
        const mime = ext === '.png' ? 'image/png'
          : ext === '.webp' ? 'image/webp'
            : ext === '.gif' ? 'image/gif'
              : ext === '.mp4' ? 'video/mp4'
                : ext === '.webm' ? 'video/webm'
                  : 'image/jpeg';
        return new Response(new Uint8Array(data), {
          headers: {
            'Content-Type': mime,
            'Cache-Control': 'private, max-age=3600',
            'Access-Control-Allow-Origin': '*'
          }
        });
      }
      if (url.host === 'autoclip' || url.host === 'autoclip-thumb') {
        const name = decodeURIComponent(url.pathname.replace(/^\//, ''));
        const base = url.host === 'autoclip' ? recordingsDir : autoclipThumbsDir;
        const target = path.resolve(base, name);
        if (path.dirname(target) !== path.resolve(base)) {
          return new Response('Forbidden', { status: 403 });
        }
        const data = await fsp.readFile(target);
        const ext = path.extname(target).toLowerCase();
        const mime = ext === '.webm' ? 'video/webm'
          : ext === '.png' ? 'image/png'
            : 'image/jpeg';
        return serveFileWithRange(request, target, mime);
      }
      if (url.host === 'sample') {
        const name = decodeURIComponent(url.pathname.replace(/^\//, ''));
        const base = path.join(__dirname, '..', 'src', 'assets', 'samples');
        const target = path.resolve(base, name);
        if (!target.startsWith(path.resolve(base))) return new Response('Forbidden', { status: 403 });
        const data = await fsp.readFile(target);
        return new Response(new Uint8Array(data), {
          headers: {
            'Content-Type': target.endsWith('.svg') ? 'image/svg+xml' : 'image/png',
            'Cache-Control': 'public, max-age=86400',
            'Access-Control-Allow-Origin': '*'
          }
        });
      }
      return new Response('Not found', { status: 404 });
    } catch {
      return new Response('Not found', { status: 404 });
    }
  });
}

function setupIpc() {
  ipcMain.handle('app:info', () => ({
    name: app.getName(),
    version: app.getVersion(),
    platform: process.platform,
    arch: process.arch,
    isPackaged: app.isPackaged,
    paths: {
      pictures: app.getPath('pictures'),
      videos: app.getPath('videos'),
      gallery: galleryDir,
      recordings: recordingsDir,
      autoclip: autoclipThumbsDir,
      userData: app.getPath('userData')
    }
  }));

  ipcMain.handle('vault:status', () => vaultStatusPayload());
  ipcMain.handle('vault:create', async (_event, password, options) => createVault(password, options || {}));
  ipcMain.handle('vault:unlock', async (_event, password, options) => unlockVault(password, options || {}));
  ipcMain.handle('vault:lock', async () => {
    clearVaultSession('manual', false);
    await clearVaultRemember();
    return vaultStatusPayload();
  });
  ipcMain.handle('vault:set-remember', async (_event, enabled) => setVaultRemember(enabled));
  ipcMain.handle('vault:touch', () => {
    touchVaultSession();
    return true;
  });
  ipcMain.handle('vault:list', () => {
    requireVaultSession();
    return vaultSessionPayload();
  });
  ipcMain.handle('vault:save', async (_event, payload) => saveVaultEntry(payload || {}));
  ipcMain.handle('vault:delete', async (_event, id) => deleteVaultEntry(String(id || '')));
  ipcMain.handle('vault:mark-used', async (_event, id) => markVaultEntryUsed(String(id || '')));
  ipcMain.handle('vault:change-password', async (_event, currentPassword, nextPassword) => (
    changeVaultMasterPassword(currentPassword, nextPassword)
  ));
  ipcMain.handle('vault:reset', async (_event, confirmation) => resetVault(confirmation));
  ipcMain.handle('vault:reveal', () => {
    if (!vaultFileExists()) return false;
    shell.showItemInFolder(vaultFile);
    return true;
  });

  ipcMain.handle('files:roots', () => fileRootDefinitions().map(publicFileRoot));
  ipcMain.handle('files:pick', () => pickFileRoot());
  ipcMain.handle('files:forget', (_event, rootId) => forgetFileRoot(rootId));
  ipcMain.handle('files:list', (_event, rootId, relativePath) => listManagedDirectory(rootId, relativePath));
  ipcMain.handle('files:open', (_event, rootId, relativePath) => openManagedLocation(rootId, relativePath));
  ipcMain.handle('files:reveal', (_event, rootId, relativePath) => revealManagedLocation(rootId, relativePath));
  ipcMain.handle('files:trash', (_event, rootId, relativePath) => trashManagedLocation(rootId, relativePath));
  ipcMain.handle('files:rename', (_event, rootId, relativePath, nextName) => renameManagedLocation(rootId, relativePath, nextName));
  ipcMain.handle('files:mkdir', (_event, rootId, relativePath, folderName) => createManagedFolder(rootId, relativePath, folderName));

  ipcMain.handle('window:minimize', () => mainWindow?.minimize());
  ipcMain.handle('window:maximize', () => {
    if (!mainWindow) return false;
    if (mainWindow.isMaximized()) mainWindow.unmaximize();
    else mainWindow.maximize();
    return mainWindow.isMaximized();
  });
  ipcMain.handle('window:close', () => mainWindow?.close());
  ipcMain.handle('window:is-maximized', () => Boolean(mainWindow?.isMaximized()));

  ipcMain.handle('pin:create', (_event, payload = {}) => {
    const resolved = resolvePinSource(payload.source);
    if (!resolved) throw new Error('That capture cannot be pinned.');
    const title = String(payload.title || 'Pinned capture').replace(/\s+/g, ' ').trim().slice(0, 120) || 'Pinned capture';
    const width = Math.max(40, Math.min(20000, Math.round(Number(payload.width) || 800)));
    const height = Math.max(40, Math.min(20000, Math.round(Number(payload.height) || 600)));
    const win = createPinWindow({ ...resolved, title, width, height });
    return { ok: true, id: win.webContents.id };
  });

  ipcMain.handle('pin:close', (event) => {
    const pin = pinForSender(event.sender);
    if (!pin) return false;
    pin.win.close();
    return true;
  });

  ipcMain.handle('pin:copy', (event) => {
    const pin = pinForSender(event.sender);
    if (!pin || pin.kind !== 'capture') return false;
    const image = nativeImage.createFromPath(pin.filePath);
    if (image.isEmpty()) return false;
    clipboard.writeImage(image);
    return true;
  });

  ipcMain.handle('pin:save', async (event) => {
    const pin = pinForSender(event.sender);
    if (!pin || pin.kind !== 'capture') return false;
    const ext = (path.extname(pin.filePath) || '.png').toLowerCase();
    const safeName = pin.title.replace(/[\\/:*?"<>|]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80) || 'SnapX capture';
    const result = await dialog.showSaveDialog(pin.win, {
      title: 'Save pinned capture',
      defaultPath: path.join(app.getPath('pictures'), `${safeName}${ext}`),
      filters: [{ name: 'Image', extensions: [ext.replace(/^\./, '') || 'png'] }]
    });
    if (result.canceled || !result.filePath) return false;
    await fsp.copyFile(pin.filePath, result.filePath);
    return result.filePath;
  });

  ipcMain.handle('display:list', () => displayList());

  ipcMain.handle('capture:sources', async (_event, types) => {
    const requested = Array.isArray(types) && types.length ? types : ['screen', 'window'];
    return listCaptureSources(requested);
  });
  ipcMain.handle('capture:preview', async () => {
    const display = screen.getDisplayNearestPoint(screen.getCursorScreenPoint());
    const sources = await desktopCapturer.getSources({
      types: ['screen'],
      thumbnailSize: { width: 1200, height: 760 },
      fetchWindowIcons: false
    });
    const source = sources.find((entry) => String(entry.display_id) === String(display.id)) || sources[0];
    if (!source) return null;
    return {
      dataUrl: source.thumbnail.toDataURL(),
      width: source.thumbnail.getSize().width,
      height: source.thumbnail.getSize().height,
      displayId: display.id
    };
  });
  ipcMain.handle('capture:region', async (_event, mode) => captureRegion(mode === 'lasso' ? 'lasso' : 'rect'));
  ipcMain.handle('capture:full', async (_event, displayId) => captureDisplay(displayId, true));
  ipcMain.handle('capture:all', async () => captureAllDisplays());
  ipcMain.handle('capture:source', async (_event, sourceId, options = {}) => captureSource(sourceId, Boolean(options.hideApp)));

  ipcMain.handle('gallery:list', () => gallery.items.map(decorateItem));
  ipcMain.handle('gallery:add', async (_event, payload) => addGalleryItem(payload));
  ipcMain.handle('gallery:remove', async (_event, id) => removeGalleryItem(id));
  ipcMain.handle('gallery:update', async (_event, id, patch) => updateGalleryItem(id, patch));
  ipcMain.handle('gallery:export', async (_event, id) => exportGalleryItem(id));
  ipcMain.handle('gallery:versions', (_event, id) => {
    const item = gallery.items.find((entry) => entry.id === id);
    if (!item) return [];
    return (item.versions || [])
      .filter((version) => version && version.fileName && fs.existsSync(path.join(galleryDir, version.fileName)))
      .map(decorateVersion);
  });
  ipcMain.handle('gallery:commit-version', async (_event, id, payload) => commitGalleryVersion(id, payload));
  ipcMain.handle('gallery:restore-version', async (_event, id, versionId) => restoreGalleryVersion(id, versionId));
  ipcMain.handle('gallery:reveal-version', (_event, id, versionId) => {
    const item = gallery.items.find((entry) => entry.id === id);
    const version = item?.versions?.find((entry) => entry.id === versionId);
    if (!version) return false;
    shell.showItemInFolder(path.join(galleryDir, version.fileName));
    return true;
  });
  ipcMain.handle('gallery:batch-update', async (_event, ids, patch) => updateGalleryItems(ids, patch));
  ipcMain.handle('gallery:batch-tag', async (_event, ids, payload) => tagGalleryItems(ids, payload));
  ipcMain.handle('gallery:batch-remove', async (_event, ids) => removeGalleryItems(ids));
  ipcMain.handle('gallery:batch-export', async (_event, ids) => exportGalleryBatch(ids));
  ipcMain.handle('tools:open', async (_event, mode) => {
    if (!['ruler', 'picker'].includes(mode)) throw new Error('Unknown screen tool.');
    const result = await captureRegion(mode);
    if (result?.tool === 'picker' && result.color?.hex) {
      clipboard.writeText(result.color.hex);
    } else if (result?.tool === 'ruler' && result.summary) {
      clipboard.writeText(result.summary);
    }
    return result;
  });
  ipcMain.handle('qr:generate', async (_event, payload = {}) => {
    const text = String(payload.text || '').trim();
    if (!text) throw new Error('Enter text or a link to generate a QR code.');
    if (text.length > 2000) throw new Error('Keep QR content under 2,000 characters.');
    const normalizeColor = (value, fallback) => (/^#[0-9a-f]{6}$/i.test(String(value || '')) ? String(value) : fallback);
    const size = Math.min(1200, Math.max(128, Math.round(Number(payload.size) || 560)));
    const level = ['L', 'M', 'Q', 'H'].includes(payload.level) ? payload.level : 'M';
    const dataUrl = await QRCode.toDataURL(text, {
      width: size,
      margin: Math.min(8, Math.max(0, Math.round(Number(payload.margin) || 2))),
      errorCorrectionLevel: level,
      color: {
        dark: normalizeColor(payload.dark, '#0B0F18'),
        light: normalizeColor(payload.light, '#FFFFFF')
      }
    });
    return { dataUrl, size, text, level };
  });
  ipcMain.handle('gallery:reveal', async (_event, id) => {
    const item = gallery.items.find((entry) => entry.id === id);
    if (!item) return false;
    shell.showItemInFolder(path.join(galleryDir, item.fileName));
    return true;
  });
  ipcMain.handle('gallery:clear', async () => {
    const count = gallery.items.length;
    for (const item of gallery.items) {
      for (const name of [item.fileName, item.thumbName]) {
        if (name) await fsp.rm(path.join(galleryDir, name), { force: true }).catch(() => {});
      }
      for (const version of item.versions || []) {
        for (const name of [version.fileName, version.thumbName]) {
          if (name) await fsp.rm(path.join(galleryDir, name), { force: true }).catch(() => {});
        }
      }
    }
    gallery = { items: [] };
    await writeJson(galleryFile, gallery);
    return count;
  });
  ipcMain.handle('gallery:stats', async () => {
    let bytes = 0;
    try {
      const files = await fsp.readdir(galleryDir);
      for (const file of files) {
        const stat = await fsp.stat(path.join(galleryDir, file)).catch(() => null);
        if (stat?.isFile()) bytes += stat.size;
      }
    } catch {
      /* ignore */
    }
    return { count: gallery.items.length, bytes, path: galleryDir };
  });

  ipcMain.handle('clipboard:image', async (_event, dataUrl) => {
    const image = nativeImage.createFromDataURL(dataUrl);
    if (image.isEmpty()) throw new Error('Could not read that image.');
    clipboard.writeImage(image);
    return true;
  });
  ipcMain.handle('clipboard:text', async (_event, text) => {
    clipboard.writeText(String(text || ''));
    return true;
  });
  ipcMain.handle('clipboard:secret', (_event, text) => {
    const value = String(text || '').slice(0, 4096);
    if (!value) return false;
    clipboard.writeText(value);
    if (sensitiveClipboardTimer) clearTimeout(sensitiveClipboardTimer);
    sensitiveClipboardTimer = setTimeout(() => {
      sensitiveClipboardTimer = null;
      try {
        if (clipboard.readText() === value) clipboard.clear();
      } catch {
        /* ignore */
      }
    }, 45 * 1000);
    sensitiveClipboardTimer.unref?.();
    return true;
  });

  ipcMain.handle('settings:get', () => publicSettings());
  ipcMain.handle('settings:update', async (_event, patch) => {
    settings = deepMerge(settings, patch);
    await writeJson(settingsFile, settings);
    if (patch && Object.prototype.hasOwnProperty.call(patch, 'behavior')) {
      try {
        app.setLoginItemSettings({
          openAtLogin: Boolean(settings.behavior.launchAtLogin),
          openAsHidden: true,
          args: ['--hidden']
        });
      } catch {
        /* ignore */
      }
    }
    if (patch && Object.prototype.hasOwnProperty.call(patch, 'shortcuts')) registerShortcuts();
    if (patch && Object.prototype.hasOwnProperty.call(patch, 'updates')) applyUpdateSettings();
    if (patch && Object.prototype.hasOwnProperty.call(patch, 'floatingToolbar')) {
      toggleFloatingToolbar(Boolean(settings.floatingToolbar));
    }
    return publicSettings();
  });
  ipcMain.handle('settings:secret-status', () => ({
    openaiKey: Boolean(getSecret('openaiKey')),
    discordWebhook: Boolean(getSecret('discordWebhook')),
    imgurClientId: Boolean(getSecret('imgurClientId'))
  }));
  ipcMain.handle('settings:set-secret', async (_event, name, value) => {
    await setSecret(name, value);
    return true;
  });

  ipcMain.handle('share:discord', (_event, payload) => shareDiscord(payload));
  ipcMain.handle('share:imgur', (_event, payload) => shareImgur(payload));

  ipcMain.handle('ai:analyze', (_event, payload) => runAiAnalysis(payload || {}));
  ipcMain.handle('ai:test', (_event, payload) => testAiConnection(payload || {}));

  ipcMain.handle('recording:set-source', (_event, displayId) => {
    recordingDisplayId = displayId;
    return true;
  });
  ipcMain.handle('recording:display-info', () => {
    const display = getRecordingDisplay();
    return {
      id: display.id,
      bounds: display.bounds,
      workArea: display.workArea,
      size: display.size,
      scaleFactor: display.scaleFactor,
      rotation: display.rotation
    };
  });
  ipcMain.handle('recording:input-start', () => startInputHook());
  ipcMain.handle('recording:input-stop', () => {
    stopInputHook();
    return true;
  });
  ipcMain.handle('recording:save', (_event, payload) => saveRecording(payload));
  ipcMain.handle('recording:save-clip', (_event, payload) => saveClipRecording(payload || {}));
  ipcMain.handle('recording:start-file', (_event, payload) => startRecordingFile(payload || {}));
  ipcMain.handle('recording:append-chunk', (_event, sessionId, bytes) => appendRecordingChunk(sessionId, bytes));
  ipcMain.handle('recording:finish-file', (_event, sessionId, payload) => finishRecordingFile(sessionId, payload || {}));
  ipcMain.handle('recording:abort-file', (_event, sessionId) => abortRecordingFile(sessionId));
  ipcMain.handle('recording:disk-space', () => getRecordingDiskSpace());
  ipcMain.handle('recording:set-awake', (_event, active) => setRecordingAwake(Boolean(active)));
  ipcMain.handle('recording:set-clip-active', (_event, active) => {
    clipBufferActive = Boolean(active);
    return clipBufferActive;
  });
  ipcMain.handle('recording:set-auto-active', (_event, active) => {
    autoClipActive = Boolean(active);
    return autoClipActive;
  });
  ipcMain.handle('autoclip:list', () => listAutoClips());
  ipcMain.handle('autoclip:save', (_event, payload) => saveAutoClip(payload || {}));
  ipcMain.handle('autoclip:update', (_event, id, patch) => updateAutoClip(String(id || ''), patch || {}));
  ipcMain.handle('autoclip:remove', (_event, id) => removeAutoClip(String(id || '')));
  ipcMain.handle('autoclip:reveal', (_event, id) => {
    const item = autoclips.items.find((entry) => entry.id === id);
    if (!item) return false;
    shell.showItemInFolder(path.join(recordingsDir, item.fileName));
    return true;
  });

  ipcMain.handle('dialog:open-image', async () => {
    const { canceled, filePaths } = await dialog.showOpenDialog(mainWindow, {
      title: 'Open an image in SnapX Pro',
      properties: ['openFile'],
      filters: [{ name: 'Images', extensions: ['png', 'jpg', 'jpeg', 'webp', 'gif', 'avif', 'bmp'] }]
    });
    if (canceled || !filePaths[0]) return null;
    const data = await fsp.readFile(filePaths[0]);
    const ext = path.extname(filePaths[0]).toLowerCase().replace('.', '');
    const mime = ext === 'png' ? 'image/png'
      : ext === 'webp' ? 'image/webp'
        : ext === 'gif' ? 'image/gif'
          : ext === 'avif' ? 'image/avif'
            : ext === 'bmp' ? 'image/bmp'
              : 'image/jpeg';
    return {
      name: path.basename(filePaths[0]),
      path: filePaths[0],
      dataUrl: `data:${mime};base64,${data.toString('base64')}`
    };
  });

  ipcMain.handle('shell:open-external', (_event, url) => {
    if (/^https?:\/\//i.test(String(url))) return shell.openExternal(url);
    return false;
  });
  ipcMain.handle('shell:show-item', (_event, target) => {
    if (!target) return false;
    shell.showItemInFolder(String(target));
    return true;
  });
  ipcMain.handle('shell:open-path', (_event, target) => {
    if (!target) return false;
    return shell.openPath(String(target));
  });

  ipcMain.handle('toolbar:set-visible', (_event, visible) => toggleFloatingToolbar(Boolean(visible)));
  ipcMain.handle('scroll:start', (_event, payload) => startScrollSession(payload));
  ipcMain.handle('scroll:frame', () => captureScrollFrame());
  ipcMain.handle('scroll:save', (_event, payload) => saveScrollCapture(payload));
  ipcMain.handle('scroll:cancel', () => {
    closeScrollWindow(true);
    return true;
  });
  ipcMain.handle('screen:permission', () => {
    if (!isMac) return 'granted';
    return systemPreferences.getMediaAccessStatus('screen');
  });
  ipcMain.handle('screen:open-permission', async () => {
    if (isMac) {
      await shell.openExternal('x-apple.systempreferences:com.apple.preference.security?Privacy_ScreenCapture');
      return true;
    }
    return false;
  });

  ipcMain.handle('notification:show', (_event, { title, body }) => {
    if (!Notification.isSupported()) return false;
    new Notification({ title: String(title || 'SnapX Pro'), body: String(body || '') }).show();
    return true;
  });

  ipcMain.handle('update:status', () => updateSnapshot());
  ipcMain.handle('update:check', () => checkForUpdates(true));
  ipcMain.handle('update:download', () => downloadUpdate());
  ipcMain.handle('update:install', () => installUpdate());

  ipcMain.on('overlay:selection', (_event, payload) => {
    if (payload?.tool) {
      finishOverlay(payload);
      return;
    }
    finishOverlay(payload && payload.dataUrl ? payload : null);
  });
  ipcMain.on('overlay:cancel', () => finishOverlay(null));

  ipcMain.on('toolbar:action', (_event, action) => {
    if (action === 'close') {
      toggleFloatingToolbar(false);
      return;
    }
    if (action === 'open') {
      if (focusCaptureOverlay(true)) return;
      showMainWindow();
      if (mainWindow) mainWindow.webContents.send('navigate', 'dashboard');
      return;
    }
    if (['region', 'full', 'window', 'record', 'gif'].includes(action)) {
      if (focusCaptureOverlay(true)) return;
      showMainWindow();
      if (mainWindow) mainWindow.webContents.send('toolbar:action', action);
    }
  });
}

function getRecordingDisplay() {
  const displays = screen.getAllDisplays();
  return displays.find((display) => String(display.id) === String(recordingDisplayId)) || screen.getPrimaryDisplay();
}

function sendInputEvent(payload) {
  if (!inputHookActive || !mainWindow || mainWindow.isDestroyed()) return;
  mainWindow.webContents.send('recording:input', payload);
}

function getKeyLabelMap() {
  if (inputHookKeyLabels || !UiohookKey) return inputHookKeyLabels;
  const overrides = {
    Escape: 'Esc',
    CapsLock: 'Caps',
    Shift: 'Shift',
    ShiftRight: 'Shift',
    Ctrl: 'Ctrl',
    CtrlRight: 'Ctrl',
    Alt: 'Alt',
    AltRight: 'Alt',
    Meta: isMac ? 'Cmd' : 'Win',
    MetaRight: isMac ? 'Cmd' : 'Win',
    ArrowLeft: '←',
    ArrowUp: '↑',
    ArrowRight: '→',
    ArrowDown: '↓',
    PageUp: 'PgUp',
    PageDown: 'PgDn',
    Insert: 'Ins',
    Delete: 'Del',
    Semicolon: ';',
    Equal: '=',
    Comma: ',',
    Minus: '-',
    Period: '.',
    Slash: '/',
    Backquote: '`',
    BracketLeft: '[',
    Backslash: '\\',
    BracketRight: ']',
    Quote: "'",
    NumpadMultiply: 'Num *',
    NumpadAdd: 'Num +',
    NumpadSubtract: 'Num −',
    NumpadDecimal: 'Num .',
    NumpadDivide: 'Num /',
    NumpadEnter: 'Num Enter',
    PrintScreen: 'PrtSc',
    ScrollLock: 'ScrLk',
    NumLock: 'NumLk'
  };
  const map = new Map();
  for (const [name, code] of Object.entries(UiohookKey)) {
    if (/^\d+$/.test(name)) continue;
    let label = overrides[name] || name;
    if (/^Numpad\d$/.test(name)) label = name.replace('Numpad', 'Num ');
    map.set(code, label);
  }
  inputHookKeyLabels = map;
  return map;
}

function ensureInputHookListeners() {
  if (inputHookListenersReady || !uIOhook) return;
  uIOhook.on('mousedown', (event) => {
    if (!inputHookActive) return;
    const point = screen.getCursorScreenPoint();
    sendInputEvent({
      type: 'click',
      x: point.x,
      y: point.y,
      button: event.button,
      clicks: event.clicks
    });
  });
  uIOhook.on('keydown', (event) => {
    if (!inputHookActive) return;
    const label = getKeyLabelMap()?.get(event.keycode);
    if (!label) return;
    const modifiers = [];
    if (event.ctrlKey) modifiers.push('Ctrl');
    if (event.altKey) modifiers.push('Alt');
    if (event.shiftKey) modifiers.push('Shift');
    if (event.metaKey) modifiers.push(isMac ? 'Cmd' : 'Win');
    const isModifier = ['Ctrl', 'Alt', 'Shift', 'Cmd', 'Win'].includes(label);
    if (isModifier) return;
    sendInputEvent({
      type: 'key',
      label: modifiers.length ? [...modifiers, label].join(' + ') : label,
      keycode: event.keycode
    });
  });
  inputHookListenersReady = true;
}

function startInputHook() {
  if (!uIOhook) return { ok: false, reason: 'unavailable' };
  if (isMac && !systemPreferences.isTrustedAccessibilityClient(false)) {
    systemPreferences.isTrustedAccessibilityClient(true);
    return { ok: false, reason: 'accessibility' };
  }
  ensureInputHookListeners();
  try {
    if (!inputHookStarted) {
      uIOhook.start();
      inputHookStarted = true;
    }
    inputHookActive = true;
    return { ok: true };
  } catch (error) {
    return { ok: false, reason: 'failed', message: error.message };
  }
}

function stopInputHook() {
  inputHookActive = false;
  if (!inputHookStarted || !uIOhook) return;
  try {
    uIOhook.stop();
  } catch {
    /* ignore */
  }
  inputHookStarted = false;
}

function setupMediaHandler() {
  session.defaultSession.setDisplayMediaRequestHandler(async (request, callback) => {
    try {
      const sources = await desktopCapturer.getSources({
        types: ['screen', 'window'],
        thumbnailSize: { width: 0, height: 0 },
        fetchWindowIcons: false
      });
      let source = null;
      if (recordingDisplayId) {
        source = sources.find((entry) => String(entry.display_id) === String(recordingDisplayId))
          || sources.find((entry) => entry.id === recordingDisplayId);
      }
      source = source || sources[0];
      if (!source) {
        callback({});
        return;
      }
      callback({
        video: source,
        ...(request.audioRequested ? { audio: 'loopback' } : {})
      });
    } catch {
      callback({});
    }
  }, { useSystemPicker: false });
}

app.on('second-instance', () => {
  showMainWindow();
});

app.whenReady().then(async () => {
  ensureDirectories();
  loadState();
  await restoreRememberedVault();
  setupProtocol();
  setupIpc();
  setupMediaHandler();
  setupApplicationMenu();
  createMainWindow();
  createTray();
  registerShortcuts();
  setupAutoUpdater();

  if (process.argv.includes('--hidden') && settings.behavior?.minimizeToTray) {
    mainWindow.once('ready-to-show', () => mainWindow.hide());
  }

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createMainWindow();
    else showMainWindow();
  });
});

app.on('window-all-closed', () => {
  if (!isMac && !settings.behavior?.closeToTray) {
    quitting = true;
    app.quit();
  }
});

app.on('before-quit', () => {
  quitting = true;
  clearVaultSession('quit', false);
  if (sensitiveClipboardTimer) {
    clearTimeout(sensitiveClipboardTimer);
    sensitiveClipboardTimer = null;
  }
  stopInputHook();
  setRecordingAwake(false);
  closeActiveRecordingSessions();
  if (updateCheckTimer) clearInterval(updateCheckTimer);
  if (updateStartupTimer) clearTimeout(updateStartupTimer);
  globalShortcut.unregisterAll();
});

app.on('will-quit', () => {
  globalShortcut.unregisterAll();
});

let reportingFatal = false;
process.on('uncaughtException', (error) => {
  if (reportingFatal) return;
  reportingFatal = true;
  try {
    console.error('[SnapX] Uncaught exception:', error);
  } catch {
    /* stdout may be unavailable in a packaged build */
  }
  reportingFatal = false;
});
process.on('unhandledRejection', (error) => {
  if (reportingFatal) return;
  reportingFatal = true;
  try {
    console.error('[SnapX] Unhandled rejection:', error);
  } catch {
    /* stdout may be unavailable in a packaged build */
  }
  reportingFatal = false;
});
