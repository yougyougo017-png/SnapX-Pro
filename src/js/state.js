import { DEMO_CAPTURES } from './data.js';
import { applyTheme, getTheme } from './themes.js';
import { DEFAULT_AUTOCLIP_SETTINGS, normalizeAutoclipSettings } from './auto-events.js';

export const state = {
  info: null,
  settings: null,
  gallery: [],
  autoclips: [],
  samples: DEMO_CAPTURES.map((item) => ({ ...item, demo: true })),
  stats: { count: 0, bytes: 0, path: '' },
  screenPermission: 'granted',
  currentPage: 'dashboard',
  currentParams: {},
  selectedCapture: null,
  editorCapture: null,
  aiCapture: null,
  busy: false,
  toolbarVisible: false,
  recordings: [],
  activity: [],
  notificationSeen: false
};

export function captures() {
  return [...state.gallery, ...state.samples];
}

export function allCaptures() {
  return captures();
}

export function getCapture(id) {
  return captures().find((item) => item.id === id) || null;
}

export function getDisplayCapture() {
  return state.gallery.find((item) => item.kind !== 'gif' && item.width > 0) || state.samples[0];
}

export function getAiCapture() {
  return getCapture(state.aiCapture) || getDisplayCapture();
}

export function findCaptureBySource(source) {
  return captures().find((item) => item.source === source);
}

export function normalizeSettings(raw = {}) {
  const defaults = {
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
    autoclip: { ...DEFAULT_AUTOCLIP_SETTINGS },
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
  return {
    ...defaults,
    ...raw,
    capture: { ...defaults.capture, ...(raw.capture || {}) },
    behavior: { ...defaults.behavior, ...(raw.behavior || {}) },
    ui: { ...defaults.ui, ...(raw.ui || {}) },
    shortcuts: { ...defaults.shortcuts, ...(raw.shortcuts || {}) },
    autoclip: normalizeAutoclipSettings({ ...defaults.autoclip, ...(raw.autoclip || {}) }),
    ai: { ...defaults.ai, ...(raw.ai || {}) },
    updates: { ...defaults.updates, ...(raw.updates || {}) },
    integrations: { ...defaults.integrations, ...(raw.integrations || {}) },
    vault: { ...defaults.vault, ...(raw.vault || {}) },
    secrets: raw.secrets || {}
  };
}

export function getAiStatus(settings = state.settings) {
  const provider = settings?.ai?.provider === 'local' ? 'local' : 'openai';
  if (provider === 'local') {
    const ready = Boolean(String(settings?.ai?.localBaseUrl || '').trim() && String(settings?.ai?.localModel || '').trim());
    return {
      provider,
      ready,
      label: 'Local AI',
      model: settings?.ai?.localModel || '',
      baseUrl: settings?.ai?.localBaseUrl || ''
    };
  }
  return {
    provider,
    ready: Boolean(settings?.secrets?.openaiKey),
    label: 'OpenAI',
    model: settings?.ai?.model || 'gpt-4o-mini',
    baseUrl: 'https://api.openai.com/v1'
  };
}

export function applySettingsTheme(settings = state.settings) {
  if (!settings) return;
  const theme = getTheme(settings.theme);
  applyTheme(theme, {
    cornerRadius: settings.ui?.cornerRadius ?? 22,
    reduceMotion: Boolean(settings.ui?.reduceMotion),
    acrylic: settings.ui?.acrylic !== false,
    density: settings.ui?.density || 'comfortable'
  });
}

export function totalBytes() {
  return captures().reduce((sum, item) => sum + (Number(item.bytes) || 0), 0);
}

export function captureTitleFromSource(source, index = 0) {
  const map = {
    region: 'Region capture',
    lasso: 'Freeform capture',
    window: 'Window capture',
    full: 'Display capture',
    display: 'Display capture',
    multi: 'All displays',
    scroll: 'Scrolling capture',
    scrolling: 'Scrolling capture',
    video: 'Screen recording',
    gif: 'GIF recording',
    import: 'Imported image'
  };
  return `${map[source] || 'SnapX capture'}${index ? ` ${index + 1}` : ''}`;
}

export function displaySize(item) {
  if (!item) return '';
  if (item.width && item.height) return `${item.width} × ${item.height}`;
  return '—';
}
