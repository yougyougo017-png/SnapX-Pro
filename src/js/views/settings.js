import { icon } from '../icons.js';
import {
  escapeHtml,
  toast,
  formatBytes,
  confirmDialog,
  acceleratorLabel,
  captureKeyCombo,
  openModal,
  setBusy,
  isMac
} from '../ui.js';
import { state, captures, getAiStatus } from '../state.js';
import { AUTO_BUFFER_OPTIONS, AUTO_ROLL_OPTIONS, AUTO_SENSITIVITY_OPTIONS } from '../auto-events.js';
import { CAPTURE_MODES, CAPTURE_DELAYS, FORMAT_OPTIONS } from '../data.js';

const SECTIONS = [
  { id: 'general', name: 'General', icon: 'settings', hint: 'Startup & behavior' },
  { id: 'capture', name: 'Capture', icon: 'capture', hint: 'Output & defaults' },
  { id: 'shortcuts', name: 'Shortcuts', icon: 'keyboard', hint: 'Global hotkeys' },
  { id: 'integrations', name: 'AI & Integrations', icon: 'ai', hint: 'Keys & sharing' },
  { id: 'storage', name: 'Storage & Privacy', icon: 'hardDrive', hint: 'Local vault' },
  { id: 'about', name: 'About', icon: 'info', hint: 'Version & credits' }
];

function toggleRow(key, label, hint, value, section) {
  return `
    <div class="switch-row">
      <div class="switch-copy"><b>${label}</b><span>${hint}</span></div>
      <button class="toggle ${value ? 'on' : ''}" data-setting-toggle="${section}.${key}" type="button" aria-label="${label}"></button>
    </div>
  `;
}

function sectionGeneral(settings) {
  const name = settings.profile?.name || 'Maya Chen';
  return `
    <section class="settings-panel">
      <div class="settings-panel-head">
        <div><span class="eyebrow"><span class="line"></span>General</span><h2>Workspace behavior</h2><p>How SnapX starts, lives in your tray, and keeps you informed.</p></div>
        <span class="pill green">${icon('check', 10)} Saved automatically</span>
      </div>

      <div class="settings-card card profile-settings">
        <div class="profile-avatar">MC</div>
        <div class="profile-copy">
          <span class="preview-side-label">Workspace profile</span>
          <h3>${escapeHtml(name)}</h3>
          <p>Personalize the name shown across your workspace.</p>
        </div>
        <div class="profile-actions">
          <button class="btn btn-secondary btn-sm" data-edit-profile type="button">${icon('pen', 12)} Edit profile</button>
          <span class="pill gold">${icon('sparkle', 10)} Pro</span>
        </div>
      </div>

      <div class="settings-card card">
        <div class="settings-card-head">
          <span class="settings-card-icon">${icon('bolt', 16)}</span>
          <div><h3>Startup</h3><p>Keep SnapX one gesture away.</p></div>
        </div>
        ${toggleRow('launchAtLogin', 'Launch at login', 'Start SnapX automatically when you sign in.', settings.behavior?.launchAtLogin, 'behavior')}
        ${toggleRow('minimizeToTray', 'Minimize to tray', 'Keep capture shortcuts live when the window is hidden.', settings.behavior?.minimizeToTray, 'behavior')}
        ${toggleRow('closeToTray', 'Close to tray', 'Closing the window hides SnapX instead of quitting.', settings.behavior?.closeToTray, 'behavior')}
      </div>

      <div class="settings-card card">
        <div class="settings-card-head">
          <span class="settings-card-icon">${icon('bell', 16)}</span>
          <div><h3>Notifications</h3><p>Subtle feedback when something important happens.</p></div>
        </div>
        ${toggleRow('notify', 'Desktop notifications', 'Notify when recordings and exports are saved.', settings.behavior?.notify, 'behavior')}
        <div class="switch-row">
          <div class="switch-copy"><b>Capture sound</b><span>A quiet shutter confirms every screenshot.</span></div>
          <button class="toggle ${settings.capture?.sound !== false ? 'on' : ''}" data-setting-toggle="capture.sound" type="button" aria-label="Capture sound"></button>
        </div>
      </div>

      <div class="settings-card card">
        <div class="settings-card-head">
          <span class="settings-card-icon">${icon('themes', 16)}</span>
          <div><h3>Appearance</h3><p>Theme, corner radius, motion and density.</p></div>
          <button class="btn btn-secondary btn-sm settings-card-action" data-nav-themes type="button">${icon('themes', 12)} Open themes</button>
        </div>
        <div class="settings-appearance-row">
          <div><span>Current theme</span><b>${escapeHtml(settings.theme || 'royal')}</b></div>
          <div><span>Corner radius</span><b>${settings.ui?.cornerRadius ?? 22}px</b></div>
          <div><span>Density</span><b>${escapeHtml(settings.ui?.density || 'comfortable')}</b></div>
          <div><span>Motion</span><b>${settings.ui?.reduceMotion ? 'Reduced' : 'Full'}</b></div>
        </div>
      </div>
    </section>
  `;
}

function sectionCapture(settings) {
  const autoclip = settings.autoclip || {};
  const rollOptions = (selected) => AUTO_ROLL_OPTIONS
    .map((seconds) => `<option value="${seconds}" ${Number(selected) === seconds ? 'selected' : ''}>${seconds} seconds</option>`)
    .join('');
  return `
    <section class="settings-panel">
      <div class="settings-panel-head">
        <div><span class="eyebrow"><span class="line"></span>Capture</span><h2>Output & defaults</h2><p>Set up the capture engine exactly the way you work.</p></div>
        <button class="btn btn-secondary btn-sm" data-test-capture type="button">${icon('camera', 12)} Test capture</button>
      </div>

      <div class="settings-card card">
        <div class="settings-card-head">
          <span class="settings-card-icon">${icon('capture', 16)}</span>
          <div><h3>Default capture mode</h3><p>What opens when you press the primary shortcut.</p></div>
        </div>
        <div class="settings-mode-grid">
          ${CAPTURE_MODES.slice(0, 4).map((mode) => `
            <button class="settings-mode ${settings.capture?.mode === mode.id ? 'active' : ''}" data-default-mode="${mode.id}" type="button">
              ${icon(mode.icon, 17)}
              <span><b>${mode.name}</b><small>${mode.hint}</small></span>
              ${icon('check', 10)}
            </button>
          `).join('')}
        </div>
        <div class="settings-field-grid">
          <div class="field">
            <label class="field-label">Default delay</label>
            <div class="chip-row">
              ${CAPTURE_DELAYS.map((value) => `<button class="chip ${Number(settings.capture?.delay) === value ? 'active' : ''}" data-default-delay="${value}" type="button">${value === 0 ? 'Off' : `${value}s`}</button>`).join('')}
            </div>
          </div>
          <div class="field">
            <label class="field-label">Output format</label>
            <select class="select" data-setting-select="capture.format">
              ${FORMAT_OPTIONS.map((format) => `<option value="${format}" ${settings.capture?.format === format ? 'selected' : ''}>${format.toUpperCase()}</option>`).join('')}
            </select>
          </div>
        </div>
      </div>

      <div class="settings-card card">
        <div class="settings-card-head">
          <span class="settings-card-icon">${icon('sliders', 16)}</span>
          <div><h3>After capture</h3><p>The little things that save seconds, every time.</p></div>
        </div>
        ${toggleRow('copyAfterCapture', 'Copy image after capture', 'The image is ready to paste before the preview appears.', settings.capture?.copyAfterCapture !== false, 'capture')}
        ${toggleRow('openEditor', 'Open editor after capture', 'Jump straight into annotations and redactions.', settings.capture?.openEditor, 'capture')}
        ${toggleRow('includeCursor', 'Include cursor', 'Keep the pointer in the captured frame.', settings.capture?.includeCursor, 'capture')}
        ${toggleRow('autoSave', 'Auto-save to library', 'Every capture lands in your local vault automatically.', settings.behavior?.autoSave !== false, 'behavior')}
      </div>

      <div class="settings-card card">
        <div class="settings-card-head">
          <span class="settings-card-icon">${icon('sparkle', 16)}</span>
          <div><h3>AutoClip watcher</h3><p>A local rolling buffer that saves highlights around audio spikes, reactions, and manual marks.</p></div>
          <span class="pill green">${icon('shieldCheck', 10)} On-device</span>
        </div>
        <div class="settings-field-grid">
          <div class="field">
            <label class="field-label">Rolling buffer</label>
            <select class="select" data-autoclip-select="bufferSeconds" data-autoclip-number>
              ${AUTO_BUFFER_OPTIONS.map((option) => `<option value="${option.seconds}" ${Number(autoclip.bufferSeconds) === option.seconds ? 'selected' : ''}>${option.label}</option>`).join('')}
            </select>
          </div>
          <div class="field">
            <label class="field-label">Signal sensitivity</label>
            <select class="select" data-autoclip-select="sensitivity">
              ${AUTO_SENSITIVITY_OPTIONS.map((option) => `<option value="${option.id}" ${autoclip.sensitivity === option.id ? 'selected' : ''}>${option.label}</option>`).join('')}
            </select>
          </div>
        </div>
        <div class="settings-field-grid">
          <div class="field">
            <label class="field-label">Keep before the event</label>
            <select class="select" data-autoclip-select="preRollSeconds" data-autoclip-number>${rollOptions(autoclip.preRollSeconds)}</select>
          </div>
          <div class="field">
            <label class="field-label">Keep after the event</label>
            <select class="select" data-autoclip-select="postRollSeconds" data-autoclip-number>${rollOptions(autoclip.postRollSeconds)}</select>
          </div>
        </div>
        <div class="switch-row">
          <div class="switch-copy"><b>Audio spikes</b><span>Detect sudden jumps in system or game audio.</span></div>
          <button class="toggle ${autoclip.detectAudio !== false ? 'on' : ''}" data-autoclip-toggle="detectAudio" type="button" aria-label="Detect audio spikes"></button>
        </div>
        <div class="switch-row">
          <div class="switch-copy"><b>Loud reactions</b><span>Detect peaks from the selected microphone.</span></div>
          <button class="toggle ${autoclip.detectLoud !== false ? 'on' : ''}" data-autoclip-toggle="detectLoud" type="button" aria-label="Detect loud reactions"></button>
        </div>
        <div class="switch-row">
          <div class="switch-copy"><b>Auto-save highlights</b><span>When off, events still appear in the recorder feed but no clip is written.</span></div>
          <button class="toggle ${autoclip.autoSave !== false ? 'on' : ''}" data-autoclip-toggle="autoSave" type="button" aria-label="Auto-save AutoClip highlights"></button>
        </div>
        <div class="settings-inline-note">${icon('info', 12)} Audio is analyzed in memory by the recorder. Clips and thumbnails stay in Videos/SnapX Pro and your local app data.</div>
      </div>

      <div class="settings-card card">
        <div class="settings-card-head">
          <span class="settings-card-icon">${icon('image', 16)}</span>
          <div><h3>Quality</h3><p>Lossless PNG by default. JPEG and WebP trade detail for size.</p></div>
        </div>
        <div class="field quality-field">
          <label class="field-label">Compression quality <span class="field-hint" data-quality-value>${settings.capture?.quality ?? 95}%</span></label>
          <div class="range-row">
            <input class="slider" type="range" min="40" max="100" value="${settings.capture?.quality ?? 95}" data-quality-slider>
          </div>
          <p class="field-hint">Applies to JPEG and WebP. PNG always stays lossless.</p>
        </div>
      </div>

      <div class="settings-card card">
        <div class="settings-card-head">
          <span class="settings-card-icon">${icon('panel', 16)}</span>
          <div><h3>Floating toolbar</h3><p>A tiny glass capture bar that follows you across apps.</p></div>
          <span class="pill ${settings.floatingToolbar ? 'green' : ''}">${settings.floatingToolbar ? 'Visible' : 'Hidden'}</span>
        </div>
        <div class="switch-row">
          <div class="switch-copy"><b>Show floating toolbar</b><span>Region, window, display, record and GIF — always one click away.</span></div>
          <button class="toggle ${settings.floatingToolbar ? 'on' : ''}" data-toolbar-toggle type="button" aria-label="Floating toolbar"></button>
        </div>
        <div class="settings-inline-note">${icon('keyboard', 12)} Toggle with <kbd>${acceleratorLabel(settings.shortcuts?.toolbar || 'CommandOrControl+Shift+4')}</kbd> from anywhere.</div>
      </div>
    </section>
  `;
}

function sectionShortcuts(settings) {
  const rows = [
    { key: 'region', name: 'Region capture', hint: 'Drag a precise area', icon: 'rectangle' },
    { key: 'full', name: 'Full display', hint: 'Capture the current monitor', icon: 'monitor' },
    { key: 'window', name: 'Window capture', hint: 'Pick any open window', icon: 'window' },
    { key: 'toolbar', name: 'Floating toolbar', hint: 'Show or hide the capture bar', icon: 'panel' },
    { key: 'clip10', name: 'Clip last 10 seconds', hint: 'Save the past 10s while recording or replaying', icon: 'timer' },
    { key: 'clip30', name: 'Clip last 30 seconds', hint: 'Save the past 30s while recording or replaying', icon: 'history' },
    { key: 'autoMark', name: 'Mark AutoClip highlight', hint: 'Save a highlight with the current event label', icon: 'sparkle' }
  ];
  return `
    <section class="settings-panel">
      <div class="settings-panel-head">
        <div><span class="eyebrow"><span class="line"></span>Shortcuts</span><h2>Global hotkeys</h2><p>Click a shortcut, then press the keys you want. Works even when SnapX is hidden.</p></div>
        <button class="btn btn-secondary btn-sm" data-reset-shortcuts type="button">${icon('rotate', 12)} Reset defaults</button>
      </div>

      <div class="settings-card card shortcuts-card">
        <div class="shortcuts-head">
          <span class="preview-side-label">System-wide shortcuts</span>
          <span class="pill green">${icon('check', 10)} Active</span>
        </div>
        <div class="shortcut-list">
          ${rows.map((row) => `
            <div class="shortcut-row">
              <span class="shortcut-icon">${icon(row.icon, 17)}</span>
              <div class="shortcut-copy"><b>${row.name}</b><span>${row.hint}</span></div>
              <button class="shortcut-recorder" data-shortcut-key="${row.key}" type="button" aria-label="Change ${row.name} shortcut">
                <span class="shortcut-keys">${String(settings.shortcuts?.[row.key] || '').split('+').map((part) => `<kbd>${escapeHtml(acceleratorLabel(part))}</kbd>`).join('')}</span>
                <span class="shortcut-edit">${icon('pen', 11)} Change</span>
              </button>
            </div>
          `).join('')}
        </div>
        <div class="settings-inline-note">${icon('info', 12)} If a shortcut is reserved by another app, SnapX will keep the previous binding.</div>
      </div>

      <div class="settings-card card">
        <div class="settings-card-head">
          <span class="settings-card-icon">${icon('keyboard', 16)}</span>
          <div><h3>Command palette</h3><p>Search everything without leaving the keyboard.</p></div>
          <span class="shortcut-static"><kbd>${acceleratorLabel('CommandOrControl+K')}</kbd></span>
        </div>
        <div class="settings-shortcut-extra">
          <div><span>Open command palette</span><kbd>${acceleratorLabel('CommandOrControl+K')}</kbd></div>
          <div><span>Confirm selection</span><kbd>Enter</kbd></div>
          <div><span>Cancel capture / close dialog</span><kbd>Esc</kbd></div>
          <div><span>Square region</span><kbd>Shift</kbd></div>
          <div><span>Nudge selection</span><kbd>Arrow keys</kbd></div>
          <div><span>Zoom in editor</span><kbd>${isMac() ? '⌘ +' : 'Ctrl +'}</kbd></div>
        </div>
      </div>
    </section>
  `;
}

function secretRow({ name, title, description, placeholder, connected, iconName, hint }) {
  return `
    <div class="integration-card ${connected ? 'connected' : ''}" data-secret-card="${name}">
      <div class="integration-head">
        <span class="integration-icon">${icon(iconName, 18)}</span>
        <div class="integration-copy">
          <div class="integration-title"><b>${title}</b>${connected ? `<span class="pill green">${icon('check', 9)} Connected</span>` : `<span class="pill">Not connected</span>`}</div>
          <p>${description}</p>
        </div>
      </div>
      <div class="secret-input-row">
        <div class="input-icon-wrap">
          ${icon('key', 14)}
          <input class="input" type="password" placeholder="${placeholder}" data-secret-input="${name}" autocomplete="off" spellcheck="false">
        </div>
        <button class="btn btn-secondary btn-sm" data-secret-save="${name}" type="button">${icon('save', 12)} Save</button>
        ${connected ? `<button class="icon-btn" data-secret-remove="${name}" type="button" data-tip="Remove key">${icon('trash', 13)}</button>` : ''}
      </div>
      ${hint ? `<div class="integration-hint">${icon('info', 11)} ${hint}</div>` : ''}
    </div>
  `;
}

function sectionIntegrations(settings) {
  const secrets = settings.secrets || {};
  const aiStatus = getAiStatus(settings);
  const provider = aiStatus.provider;
  const localReady = provider === 'local' && aiStatus.ready;
  return `
    <section class="settings-panel">
      <div class="settings-panel-head">
        <div><span class="eyebrow"><span class="line"></span>AI & Integrations</span><h2>Connect your tools</h2><p>Run AI in the cloud with your own key, or keep every screenshot on your machine with a local server.</p></div>
        <span class="pill ${aiStatus.ready ? 'green' : 'gold'}" data-ai-header-badge>${icon(aiStatus.ready ? 'bolt' : 'lock', 10)} ${aiStatus.ready ? `${aiStatus.label} ready` : 'AI optional'}</span>
      </div>

      <div class="settings-card card">
        <div class="settings-card-head">
          <span class="settings-card-icon">${icon('ai', 16)}</span>
          <div><h3>SnapX AI</h3><p>Optional vision for OCR, summaries, code and sensitive-data detection. Cloud or local.</p></div>
        </div>
        <div class="settings-field-grid integration-options">
          <div class="field">
            <label class="field-label">AI provider</label>
            <select class="select" data-setting-select="ai.provider" data-ai-provider-select>
              <option value="openai" ${provider === 'openai' ? 'selected' : ''}>OpenAI · cloud key</option>
              <option value="local" ${provider === 'local' ? 'selected' : ''}>Local server · no key</option>
            </select>
          </div>
          <div class="field">
            <label class="field-label">Status</label>
            <div class="settings-inline-box" data-ai-status>${icon(aiStatus.ready ? 'bolt' : 'sparkle', 13)} ${aiStatus.ready ? `${aiStatus.label} is ready.` : provider === 'local' ? 'Add a server and vision model.' : 'Add an OpenAI key to go live.'}</div>
          </div>
        </div>

        <div data-ai-provider-panel="openai" ${provider === 'openai' ? '' : 'hidden'}>
          ${secretRow({
            name: 'openaiKey',
            title: 'OpenAI API key',
            description: 'Powers live OCR, summaries, code extraction, auto-blur detection and object-removal planning.',
            placeholder: 'sk-…',
            connected: secrets.openaiKey,
            iconName: 'sparkle',
            hint: 'Use a restricted project key with only the models you need. SnapX calls api.openai.com directly.'
          })}
          <div class="settings-field-grid integration-options">
            <div class="field">
              <label class="field-label">OpenAI model</label>
              <select class="select" data-setting-select="ai.model">
                <option value="gpt-4o-mini" ${settings.ai?.model === 'gpt-4o-mini' ? 'selected' : ''}>GPT-4o mini · fast</option>
                <option value="gpt-4o" ${settings.ai?.model === 'gpt-4o' ? 'selected' : ''}>GPT-4o · best quality</option>
                <option value="gpt-4.1-mini" ${settings.ai?.model === 'gpt-4.1-mini' ? 'selected' : ''}>GPT-4.1 mini</option>
              </select>
            </div>
            <div class="field">
              <label class="field-label">Requests go to</label>
              <div class="settings-inline-box">${icon('cloud', 13)} api.openai.com · only when you run a cloud tool.</div>
            </div>
          </div>
        </div>

        <div data-ai-provider-panel="local" ${provider === 'local' ? '' : 'hidden'}>
          <div class="integration-card ${localReady ? 'connected' : ''}" data-ai-local-card>
            <div class="integration-head">
              <span class="integration-icon">${icon('monitor', 18)}</span>
              <div class="integration-copy">
                <div class="integration-title"><b>Local AI server</b><span class="pill ${localReady ? 'green' : ''}" data-ai-local-pill>${icon(localReady ? 'check' : 'monitor', 9)} ${localReady ? 'Configured' : 'Setup needed'}</span></div>
                <p>No API key. Works with Ollama, LM Studio, and any OpenAI-compatible vision server.</p>
              </div>
            </div>
            <div class="settings-field-grid integration-options">
              <div class="field">
                <label class="field-label">Server address</label>
                <input class="input" data-setting-input="ai.localBaseUrl" data-ai-local-url value="${escapeHtml(settings.ai?.localBaseUrl || '')}" placeholder="http://127.0.0.1:11434/v1" autocomplete="off" spellcheck="false">
              </div>
              <div class="field">
                <label class="field-label">Vision model</label>
                <input class="input" data-setting-input="ai.localModel" data-ai-local-model value="${escapeHtml(settings.ai?.localModel || '')}" placeholder="llava" autocomplete="off" spellcheck="false">
              </div>
            </div>
            <div class="integration-hint">${icon('shieldCheck', 11)} Screenshots are sent only to the address above. No OpenAI key is used while Local AI is selected.</div>
            <div class="integration-hint">${icon('info', 11)} Ollama: install it, then run <code>ollama pull llava</code>. LM Studio: load a vision model and start the local server.</div>
            <div class="integration-actions">
              <button class="btn btn-secondary btn-sm" data-ai-test type="button">${icon('bolt', 12)} Test connection</button>
              <button class="btn btn-ghost btn-sm" data-ai-preset="ollama" type="button">Use Ollama</button>
              <button class="btn btn-ghost btn-sm" data-ai-preset="lmstudio" type="button">Use LM Studio</button>
            </div>
            <div class="integration-hint" data-ai-test-result hidden></div>
          </div>
        </div>
      </div>

      <div class="settings-card card">
        <div class="settings-card-head">
          <span class="settings-card-icon">${icon('share', 16)}</span>
          <div><h3>Sharing</h3><p>Send captures to Discord or Imgur in one click.</p></div>
        </div>
        ${secretRow({
          name: 'discordWebhook',
          title: 'Discord webhook',
          description: 'Post captures directly into a Discord channel.',
          placeholder: 'https://discord.com/api/webhooks/…',
          connected: secrets.discordWebhook,
          iconName: 'discord',
          hint: 'Channel settings → Integrations → Webhooks → New Webhook → Copy URL.'
        })}
        ${secretRow({
          name: 'imgurClientId',
          title: 'Imgur Client ID',
          description: 'Create instant public image links.',
          placeholder: 'Your Imgur Client ID',
          connected: secrets.imgurClientId,
          iconName: 'imgur',
          hint: 'Register an application at api.imgur.com/oauth2/addclient to get a Client ID.'
        })}
        <div class="integration-card">
          <div class="integration-head">
            <span class="integration-icon">${icon('drive', 18)}</span>
            <div class="integration-copy">
              <div class="integration-title"><b>Google Drive</b><span class="pill">Export-only</span></div>
              <p>Save a local copy and open Drive to upload it. Direct OAuth sync is on the roadmap.</p>
            </div>
            <button class="btn btn-secondary btn-sm" data-open-drive type="button">${icon('external', 12)} Open Drive</button>
          </div>
        </div>
      </div>

      <div class="settings-card card">
        <div class="settings-card-head">
          <span class="settings-card-icon">${icon('cloud', 16)}</span>
          <div><h3>Cloud sync</h3><p>Optional encrypted sync across your devices.</p></div>
          <span class="pill">${icon('sparkle', 10)} Coming soon</span>
        </div>
        <div class="switch-row">
          <div class="switch-copy"><b>Sync library across devices</b><span>End-to-end encrypted sync is planned. Everything stays local until it ships.</span></div>
          <button class="toggle" disabled aria-disabled="true" title="Cloud sync is coming soon" aria-label="Cloud sync (coming soon)" type="button"></button>
        </div>
      </div>
    </section>
  `;
}

function sectionStorage(settings) {
  const bytes = captures().reduce((sum, item) => sum + (Number(item.bytes) || 0), 0);
  const real = state.gallery.length;
  const samples = state.samples.length;
  return `
    <section class="settings-panel">
      <div class="settings-panel-head">
        <div><span class="eyebrow"><span class="line"></span>Storage & Privacy</span><h2>Your local vault</h2><p>No account required. No silent uploads. Your captures live on your machine.</p></div>
        <span class="pill green">${icon('shieldCheck', 10)} Local-first</span>
      </div>

      <div class="storage-overview card">
        <div class="storage-overview-ring" style="--usage:31%"><span>31<small>%</small></span></div>
        <div class="storage-overview-copy">
          <span class="preview-side-label">SnapX Pro library</span>
          <h3>${formatBytes(bytes)} <span>across ${captures().length} captures</span></h3>
          <p>${real} saved by you · ${samples} curated samples · images, GIFs and recordings</p>
          <div class="storage-bar"><i style="width:31%"></i></div>
          <div class="storage-bar-labels"><span>31% of your 20 GB local budget</span><span>Plenty of room</span></div>
        </div>
        <div class="storage-overview-actions">
          <button class="btn btn-secondary btn-sm" data-reveal-library type="button">${icon('folderOpen', 12)} Reveal library</button>
          <button class="btn btn-secondary btn-sm" data-open-videos type="button">${icon('video', 12)} Open videos</button>
        </div>
      </div>

      <div class="settings-card card">
        <div class="settings-card-head">
          <span class="settings-card-icon">${icon('database', 16)}</span>
          <div><h3>Library</h3><p>Where every screenshot and GIF is stored.</p></div>
        </div>
        <div class="storage-path-row">
          <span class="storage-path-icon">${icon('folder', 16)}</span>
          <div><span>Gallery folder</span><b>${escapeHtml(state.stats.path || state.info?.paths?.gallery || 'Pictures/SnapX Pro')}</b></div>
          <button class="icon-btn" data-reveal-library type="button" data-tip="Reveal folder">${icon('external', 13)}</button>
        </div>
        <div class="storage-path-row">
          <span class="storage-path-icon">${icon('video', 16)}</span>
          <div><span>Recordings folder</span><b>${escapeHtml(state.info?.paths?.recordings || 'Videos/SnapX Pro')}</b></div>
          <button class="icon-btn" data-open-videos type="button" data-tip="Open videos">${icon('external', 13)}</button>
        </div>
        <div class="storage-path-row">
          <span class="storage-path-icon">${icon('lock', 16)}</span>
          <div><span>Settings & secrets</span><b>${escapeHtml(state.info?.paths?.userData || 'AppData/SnapX Pro')}</b></div>
          <button class="icon-btn" data-open-userdata type="button" data-tip="Open settings folder">${icon('external', 13)}</button>
        </div>
      </div>

      <div class="settings-card card">
        <div class="settings-card-head">
          <span class="settings-card-icon">${icon('shieldCheck', 16)}</span>
          <div><h3>Privacy controls</h3><p>Decide exactly what stays on this device.</p></div>
        </div>
        ${toggleRow('autoSave', 'Auto-save captures', 'Save every capture to the local library.', settings.behavior?.autoSave !== false, 'behavior')}
        <div class="switch-row">
          <div class="switch-copy"><b>Hide curated samples</b><span>Remove the six sample captures from your library.</span></div>
          <button class="toggle ${settings.samplesHidden ? 'on' : ''}" data-setting-toggle="samplesHidden" type="button" aria-label="Hide samples"></button>
        </div>
        <div class="danger-zone">
          <div><b>Clear local library</b><span>Delete every user capture and thumbnail from this device. Samples are not affected.</span></div>
          <button class="btn btn-danger btn-sm" data-clear-library type="button">${icon('trash', 12)} Clear library</button>
        </div>
      </div>

      <div class="privacy-note-card card">
        <span class="privacy-note-icon">${icon('lock', 20)}</span>
        <div><b>Built privacy-first</b><p>Screen captures are processed locally. AI only runs when you press an AI tool: OpenAI uses your key, while Local AI sends the image only to your configured server. Secrets are encrypted with the OS secure storage.</p></div>
      </div>
    </section>
  `;
}

function sectionAbout(ctx) {
  const info = state.info || {};
  return `
    <section class="settings-panel">
      <div class="settings-panel-head">
        <div><span class="eyebrow"><span class="line"></span>About</span><h2>The story in a pixel</h2><p>SnapX Pro is built for people who see the details.</p></div>
        <span class="pill gold">${icon('sparkle', 10)} Version ${escapeHtml(info.version || '1.0.0')}</span>
      </div>

      <div class="about-hero card gold-edge">
        <img src="assets/app-icon.png" alt="SnapX Pro">
        <div class="about-copy">
          <span class="eyebrow"><span class="line"></span>SnapX Labs</span>
          <h2>SnapX <span class="grad">Pro</span></h2>
          <p>Capture everything. Miss nothing. A premium screenshot and recording studio built for speed, clarity and beautiful output.</p>
          <div class="about-tags"><span>Windows</span><span>macOS</span><span>Local-first</span><span>AI-ready</span></div>
        </div>
        <div class="about-actions">
          <button class="btn btn-primary" data-check-updates type="button">${icon('cloudDown', 14)} Check for updates</button>
          <button class="btn btn-secondary" data-open-github type="button">${icon('code', 14)} View on GitHub</button>
        </div>
      </div>

      <div class="about-grid">
        <div class="settings-card card">
          <div class="settings-card-head"><span class="settings-card-icon">${icon('info', 16)}</span><div><h3>Build information</h3><p>Exactly what is running under the hood.</p></div></div>
          <div class="about-info-list">
            <div><span>SnapX Pro</span><b>${escapeHtml(info.version || '1.0.0')}</b></div>
            <div><span>Electron</span><b>${escapeHtml(info.versions?.electron || window.snapx?.versions?.electron || '—')}</b></div>
            <div><span>Chromium</span><b>${escapeHtml(info.versions?.chrome || window.snapx?.versions?.chrome || '—')}</b></div>
            <div><span>Node</span><b>${escapeHtml(info.versions?.node || window.snapx?.versions?.node || '—')}</b></div>
            <div><span>Platform</span><b>${escapeHtml(info.platform || window.snapx?.platform || '—')} · ${escapeHtml(info.arch || '—')}</b></div>
            <div><span>Distribution</span><b>${info.isPackaged ? 'Packaged build' : 'Development build'}</b></div>
          </div>
        </div>
        <div class="settings-card card">
          <div class="settings-card-head"><span class="settings-card-icon">${icon('heart', 16)}</span><div><h3>Made with</h3><p>Small, sharp tools chosen with care.</p></div></div>
          <div class="made-with-grid">
            <span>${icon('bolt', 12)} Vanilla ES modules</span>
            <span>${icon('image', 12)} Electron capture</span>
            <span>${icon('sparkle', 12)} Optional OpenAI</span>
            <span>${icon('qr', 12)} jsQR</span>
            <span>${icon('gif', 12)} gifenc</span>
            <span>${icon('type', 12)} Manrope + Sora</span>
          </div>
          <p class="about-footnote">No tracking. No ads. No telemetry. Just a very fast capture studio.</p>
        </div>
      </div>

      <div class="settings-card card update-card" data-update-card>
        <div class="settings-card-head">
          <span class="settings-card-icon">${icon('cloudDown', 16)}</span>
          <div><h3>App updates</h3><p>Verified GitHub Releases, checked quietly in the background.</p></div>
          <span class="pill gold" data-update-badge>Ready</span>
        </div>
        <div class="update-status">
          <div class="update-status-copy">
            <b data-update-title>SnapX Pro ${escapeHtml(info.version || '1.0.0')}</b>
            <span data-update-detail>Check GitHub Releases for a newer build.</span>
          </div>
          <div class="update-actions">
            <button class="btn btn-primary btn-sm" data-update-check type="button">${icon('rotate', 13)} Check now</button>
            <button class="btn btn-primary btn-sm" data-update-download type="button" hidden>${icon('download', 13)} Download update</button>
            <button class="btn btn-primary btn-sm" data-update-install type="button" hidden>${icon('rotate', 13)} Restart &amp; install</button>
            <button class="btn btn-secondary btn-sm" data-update-releases type="button" hidden>${icon('external', 12)} Open releases</button>
          </div>
        </div>
        <div class="update-progress" data-update-progress hidden>
          <div class="update-progress-track"><span data-update-progress-bar></span></div>
          <span data-update-progress-label>0%</span>
        </div>
        <div class="update-toggles">
          ${toggleRow('autoCheck', 'Check automatically', 'Look for new versions on launch and every six hours.', state.settings?.updates?.autoCheck !== false, 'updates')}
          ${toggleRow('autoDownload', 'Download automatically', 'Fetch updates in the background, then ask before restarting.', Boolean(state.settings?.updates?.autoDownload), 'updates')}
        </div>
        <p class="update-footnote" data-update-footnote>Updates come from GitHub Releases and are verified against the published checksum. Installed builds only.</p>
      </div>

      <div class="about-links card">
        <button data-open-link="https://github.com/yougyougo017-png/SnapX-Pro" type="button">${icon('code', 14)} GitHub repository ${icon('external', 10)}</button>
        <button data-open-link="https://github.com/yougyougo017-png/SnapX-Pro/releases" type="button">${icon('download', 14)} Release notes ${icon('external', 10)}</button>
        <button data-open-link="https://github.com/yougyougo017-png/SnapX-Pro/issues" type="button">${icon('alert', 14)} Report an issue ${icon('external', 10)}</button>
        <span>© 2026 SnapX Labs · MIT License</span>
      </div>
    </section>
  `;
}

function sectionMarkup(section, settings, ctx) {
  if (section === 'capture') return sectionCapture(settings);
  if (section === 'shortcuts') return sectionShortcuts(settings);
  if (section === 'integrations') return sectionIntegrations(settings);
  if (section === 'storage') return sectionStorage(settings);
  if (section === 'about') return sectionAbout(ctx);
  return sectionGeneral(settings);
}

const UPDATE_BADGES = {
  idle: ['Ready', 'gold'],
  checking: ['Checking', 'blue'],
  available: ['Update available', 'gold'],
  downloading: ['Downloading', 'blue'],
  downloaded: ['Ready to install', 'green'],
  'not-available': ['Up to date', 'green'],
  error: ['Check failed', 'red'],
  disabled: ['Manual', 'gold']
};

function updateCheckedLabel(iso) {
  if (!iso) return null;
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return null;
  return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

function paintUpdateCard(card, update) {
  if (!card || !update) return;
  const version = update.currentVersion || state.info?.version || '1.0.0';
  const displayStatus = update.canCheck ? (update.status || 'idle') : 'disabled';
  const [badgeLabel, badgeTone] = UPDATE_BADGES[displayStatus] || UPDATE_BADGES.idle;
  const checked = updateCheckedLabel(update.lastChecked);

  const badge = card.querySelector('[data-update-badge]');
  if (badge) {
    badge.textContent = badgeLabel;
    badge.className = `pill ${badgeTone}`;
  }

  const title = card.querySelector('[data-update-title]');
  const detail = card.querySelector('[data-update-detail]');
  let titleText = `SnapX Pro ${version}`;
  let detailText = 'Check GitHub Releases for a newer build.';

  if (displayStatus === 'checking') {
    titleText = 'Looking for updates…';
    detailText = 'Contacting GitHub Releases.';
  } else if (displayStatus === 'available') {
    titleText = `Version ${update.version || 'new'} is available`;
    detailText = 'Download it now. Your current install stays untouched until you restart.';
  } else if (displayStatus === 'downloading') {
    titleText = `Downloading ${update.version || 'update'}`;
    detailText = `${formatBytes(update.transferred)} of ${formatBytes(update.total)} · ${formatBytes(update.bytesPerSecond)}/s`;
  } else if (displayStatus === 'downloaded') {
    titleText = `Version ${update.version || 'new'} is ready`;
    detailText = 'Restart SnapX Pro to finish installing. Your settings and library stay put.';
  } else if (displayStatus === 'not-available') {
    titleText = "You're on the latest version";
    detailText = checked ? `Checked at ${checked} · SnapX Pro ${version}` : `You are running SnapX Pro ${version}.`;
  } else if (displayStatus === 'error') {
    titleText = "Couldn't check for updates";
    detailText = update.message || 'Try again in a moment.';
  } else if (displayStatus === 'disabled') {
    titleText = 'Auto-updates unavailable';
    detailText = update.message || update.supportMessage || 'Auto-updates are available in packaged builds.';
  }

  if (title) title.textContent = titleText;
  if (detail) detail.textContent = detailText;

  const progress = card.querySelector('[data-update-progress]');
  const progressBar = card.querySelector('[data-update-progress-bar]');
  const progressLabel = card.querySelector('[data-update-progress-label]');
  const percent = Math.max(0, Math.min(100, Number(update.progress) || 0));
  if (progress) progress.hidden = !(displayStatus === 'downloading' || displayStatus === 'downloaded');
  if (progressBar) progressBar.style.width = `${percent}%`;
  if (progressLabel) progressLabel.textContent = `${percent}%`;

  const checkButton = card.querySelector('[data-update-check]');
  const downloadButton = card.querySelector('[data-update-download]');
  const installButton = card.querySelector('[data-update-install]');
  const releasesButton = card.querySelector('[data-update-releases]');
  if (checkButton) {
    checkButton.hidden = !update.canCheck || ['checking', 'downloading', 'downloaded'].includes(displayStatus);
    checkButton.disabled = displayStatus === 'checking' || displayStatus === 'downloading';
  }
  if (downloadButton) downloadButton.hidden = displayStatus !== 'available';
  if (installButton) installButton.hidden = displayStatus !== 'downloaded';
  if (releasesButton) releasesButton.hidden = !(displayStatus === 'disabled' || displayStatus === 'error');

  const footnote = card.querySelector('[data-update-footnote]');
  if (footnote) {
    footnote.textContent = update.platform === 'darwin'
      ? 'This macOS build is unsigned, so updates install manually from GitHub Releases.'
      : update.isPortable
        ? 'Portable builds do not auto-update. Grab the latest portable build from GitHub Releases.'
        : 'Updates come from GitHub Releases and are verified against the published checksum. Installed builds only.';
  }
}

async function hydrateUpdateCard(root, ctx) {
  const card = root.querySelector('[data-update-card]');
  const updates = window.snapx?.updates;
  if (!card || !updates) return;

  const apply = (update) => {
    if (card.isConnected) paintUpdateCard(card, update);
  };

  card.querySelector('[data-update-check]')?.addEventListener('click', async (event) => {
    const button = event.currentTarget;
    setBusy(button, true, 'Checking…');
    try {
      apply(await updates.check());
    } catch (error) {
      toast(error.message || 'Could not check for updates', { type: 'error' });
    } finally {
      setBusy(button, false);
    }
  });

  card.querySelector('[data-update-download]')?.addEventListener('click', async (event) => {
    const button = event.currentTarget;
    setBusy(button, true, 'Starting…');
    try {
      apply(await updates.download());
    } catch (error) {
      toast(error.message || 'Could not download the update', { type: 'error' });
    } finally {
      setBusy(button, false);
    }
  });

  card.querySelector('[data-update-install]')?.addEventListener('click', async (event) => {
    const button = event.currentTarget;
    button.disabled = true;
    try {
      const started = await updates.install();
      if (!started) {
        button.disabled = false;
        toast('The update is not ready to install yet.', { type: 'error' });
      }
    } catch (error) {
      button.disabled = false;
      toast(error.message || 'Could not restart the updater', { type: 'error' });
    }
  });

  card.querySelector('[data-update-releases]')?.addEventListener('click', async () => {
    const snapshot = await updates.status().catch(() => null);
    window.snapx.app.openExternal(snapshot?.releasesUrl || 'https://github.com/yougyougo017-png/SnapX-Pro/releases');
  });

  let snapshot = null;
  try {
    snapshot = await updates.status();
  } catch {
    /* ignore */
  }
  if (!card.isConnected) return;
  if (snapshot) apply(snapshot);

  const unsubscribe = updates.onStatus?.(apply);
  if (typeof unsubscribe === 'function') ctx.onCleanup?.(unsubscribe);
}

export function renderSettings(ctx, root, params = {}) {
  let section = params.section || 'general';
  const settings = state.settings || {};

  root.innerHTML = `
    <div class="page settings-page">
      <div class="page-head">
        <div class="page-head-copy">
          <div class="eyebrow"><span class="eyebrow-dot"></span>Settings<span class="line"></span>SnapX Pro</div>
          <h1 class="page-title">Tune the <span class="grad">perfect workspace.</span></h1>
          <p class="page-sub">Every preference is saved instantly. Nothing here breaks your flow.</p>
        </div>
        <div class="page-actions">
          <span class="pill green">${icon('check', 10)} All changes saved</span>
          <button class="btn btn-secondary" data-reset-settings type="button">${icon('rotate', 14)} Restore defaults</button>
        </div>
      </div>

      <div class="settings-layout">
        <aside class="settings-nav card">
          ${SECTIONS.map((entry) => `
            <button class="settings-nav-item ${entry.id === section ? 'active' : ''}" data-settings-section="${entry.id}" type="button">
              <span class="settings-nav-icon">${icon(entry.icon, 15)}</span>
              <span><b>${entry.name}</b><small>${entry.hint}</small></span>
              ${icon('chevronRight', 11)}
            </button>
          `).join('')}
          <div class="settings-nav-foot">
            <span class="status-dot"></span>
            <div><b>Capture engine</b><span>Online and ready</span></div>
          </div>
        </aside>
        <div class="settings-content" data-settings-content>
          ${sectionMarkup(section, settings, ctx)}
        </div>
      </div>
    </div>
  `;

  const save = (patch, options = {}) => ctx.saveSettings(patch, { silent: true, ...options });

  root.querySelectorAll('[data-settings-section]').forEach((button) => {
    button.addEventListener('click', () => ctx.navigate('settings', { section: button.dataset.settingsSection }));
  });
  root.querySelectorAll('[data-nav-themes]').forEach((button) => button.addEventListener('click', () => ctx.navigate('themes')));

  root.querySelectorAll('[data-setting-toggle]').forEach((toggle) => {
    toggle.addEventListener('click', () => {
      const [group, key] = toggle.dataset.settingToggle.split('.');
      const next = !toggle.classList.contains('on');
      toggle.classList.toggle('on', next);
      save({ [group]: { [key]: next } });
      toast('Preference saved', { type: 'success', duration: 1600 });
    });
  });

  root.querySelectorAll('[data-setting-select]').forEach((select) => {
    select.addEventListener('change', () => {
      const [group, key] = select.dataset.settingSelect.split('.');
      save({ [group]: { [key]: select.value } });
      toast('Preference saved', { type: 'success', duration: 1600 });
    });
  });

  root.querySelectorAll('[data-setting-input]').forEach((input) => {
    input.addEventListener('change', () => {
      const [group, key] = input.dataset.settingInput.split('.');
      save({ [group]: { [key]: input.value.trim() } });
      toast('Preference saved', { type: 'success', duration: 1600 });
    });
  });

  root.querySelectorAll('[data-autoclip-select]').forEach((select) => {
    select.addEventListener('change', () => {
      const numeric = select.hasAttribute('data-autoclip-number');
      save({ autoclip: { [select.dataset.autoclipSelect]: numeric ? Number(select.value) : select.value } });
      toast('AutoClip preference saved', { type: 'success', duration: 1600 });
    });
  });

  root.querySelectorAll('[data-autoclip-toggle]').forEach((toggle) => {
    toggle.addEventListener('click', () => {
      const next = !toggle.classList.contains('on');
      toggle.classList.toggle('on', next);
      save({ autoclip: { [toggle.dataset.autoclipToggle]: next } });
      toast('AutoClip preference saved', { type: 'success', duration: 1600 });
    });
  });

  root.querySelectorAll('[data-default-mode]').forEach((button) => {
    button.addEventListener('click', () => {
      root.querySelectorAll('[data-default-mode]').forEach((entry) => entry.classList.toggle('active', entry === button));
      save({ capture: { mode: button.dataset.defaultMode } });
    });
  });

  root.querySelectorAll('[data-default-delay]').forEach((button) => {
    button.addEventListener('click', () => {
      root.querySelectorAll('[data-default-delay]').forEach((entry) => entry.classList.toggle('active', entry === button));
      save({ capture: { delay: Number(button.dataset.defaultDelay) } });
    });
  });

  const qualitySlider = root.querySelector('[data-quality-slider]');
  qualitySlider?.addEventListener('input', () => {
    root.querySelector('[data-quality-value]').textContent = `${qualitySlider.value}%`;
  });
  qualitySlider?.addEventListener('change', () => save({ capture: { quality: Number(qualitySlider.value) } }));

  root.querySelector('[data-toolbar-toggle]')?.addEventListener('click', async (event) => {
    const button = event.currentTarget;
    const next = !button.classList.contains('on');
    button.classList.toggle('on', next);
    const visible = await window.snapx.toolbar.setVisible(next).catch(() => next);
    state.toolbarVisible = Boolean(visible);
    await ctx.refreshSettings();
    toast(visible ? 'Floating toolbar is visible' : 'Floating toolbar hidden', { type: 'success' });
  });

  root.querySelector('[data-test-capture]')?.addEventListener('click', () => ctx.runCaptureMode('region'));

  root.querySelectorAll('[data-shortcut-key]').forEach((recorder) => {
    recorder.addEventListener('click', () => {
      if (recorder.classList.contains('listening')) return;
      recorder.classList.add('listening');
      const key = recorder.dataset.shortcutKey;
      const keyEl = recorder.querySelector('.shortcut-keys');
      keyEl.innerHTML = '<span class="shortcut-listening">Press keys…</span>';
      const handler = async (event) => {
        event.preventDefault();
        event.stopPropagation();
        if (event.key === 'Escape') {
          document.removeEventListener('keydown', handler, true);
          recorder.classList.remove('listening');
          keyEl.innerHTML = String(state.settings.shortcuts?.[key] || '').split('+').map((part) => `<kbd>${escapeHtml(acceleratorLabel(part))}</kbd>`).join('');
          return;
        }
        const combo = captureKeyCombo(event);
        if (!combo || !combo.includes('+')) return;
        document.removeEventListener('keydown', handler, true);
        recorder.classList.remove('listening');
        keyEl.innerHTML = combo.split('+').map((part) => `<kbd>${escapeHtml(acceleratorLabel(part))}</kbd>`).join('');
        save({ shortcuts: { [key]: combo } });
        toast('Shortcut updated', { type: 'success', detail: acceleratorLabel(combo) });
      };
      document.addEventListener('keydown', handler, true);
    });
  });

  root.querySelector('[data-reset-shortcuts]')?.addEventListener('click', async () => {
    const defaults = {
      region: 'CommandOrControl+Shift+1',
      full: 'CommandOrControl+Shift+2',
      window: 'CommandOrControl+Shift+3',
      toolbar: 'CommandOrControl+Shift+4',
      clip10: 'CommandOrControl+Shift+5',
      clip30: 'CommandOrControl+Shift+6',
      autoMark: 'CommandOrControl+Shift+7'
    };
    await save({ shortcuts: defaults });
    toast('Shortcuts reset to defaults', { type: 'success' });
    ctx.navigate('settings', { section: 'shortcuts' });
  });

  root.querySelectorAll('[data-secret-save]').forEach((button) => {
    button.addEventListener('click', async () => {
      const name = button.dataset.secretSave;
      const input = root.querySelector(`[data-secret-input="${name}"]`);
      const value = input?.value.trim();
      if (!value) {
        toast('Paste a value first', { type: 'info' });
        input?.focus();
        return;
      }
      setBusy(button, true, 'Saving…');
      try {
        await window.snapx.settings.setSecret(name, value);
        input.value = '';
        await ctx.refreshSettings();
        toast(`${name === 'openaiKey' ? 'OpenAI key' : name === 'discordWebhook' ? 'Discord webhook' : 'Imgur Client ID'} saved securely`, { type: 'success' });
        ctx.navigate('settings', { section: 'integrations' });
      } catch (error) {
        toast(error.message || 'Could not save secret', { type: 'error' });
      } finally {
        setBusy(button, false);
      }
    });
  });

  root.querySelectorAll('[data-secret-remove]').forEach((button) => {
    button.addEventListener('click', async () => {
      const name = button.dataset.secretRemove;
      const yes = await confirmDialog({ title: 'Remove this connection?', message: 'SnapX will no longer be able to use this credential.', confirmLabel: 'Remove', danger: true });
      if (!yes) return;
      try {
        await window.snapx.settings.setSecret(name, '');
        await ctx.refreshSettings();
        toast('Credential removed');
        ctx.navigate('settings', { section: 'integrations' });
      } catch (error) {
        toast(error.message || 'Could not remove credential', { type: 'error' });
      }
    });
  });

  const aiProviderSelect = root.querySelector('[data-ai-provider-select]');
  const aiStatusBox = root.querySelector('[data-ai-status]');
  const updateAiPanels = () => {
    const provider = aiProviderSelect?.value === 'local' ? 'local' : 'openai';
    root.querySelectorAll('[data-ai-provider-panel]').forEach((panel) => {
      panel.hidden = panel.dataset.aiProviderPanel !== provider;
    });
    const localUrl = root.querySelector('[data-ai-local-url]')?.value.trim() || '';
    const localModel = root.querySelector('[data-ai-local-model]')?.value.trim() || '';
    const localReady = Boolean(localUrl && localModel);
    const ready = provider === 'local' ? localReady : Boolean(state.settings?.secrets?.openaiKey);
    if (aiStatusBox) {
      aiStatusBox.innerHTML = `${icon(ready ? 'bolt' : 'sparkle', 13)} ${ready ? `${provider === 'local' ? 'Local AI' : 'OpenAI'} is ready.` : provider === 'local' ? 'Add a server and vision model.' : 'Add an OpenAI key to go live.'}`;
    }
    const headerBadge = root.querySelector('[data-ai-header-badge]');
    if (headerBadge) {
      headerBadge.className = `pill ${ready ? 'green' : 'gold'}`;
      headerBadge.innerHTML = `${icon(ready ? 'bolt' : 'lock', 10)} ${ready ? `${provider === 'local' ? 'Local AI' : 'OpenAI'} ready` : 'AI optional'}`;
    }
    root.querySelector('[data-ai-local-card]')?.classList.toggle('connected', provider === 'local' && localReady);
    const localPill = root.querySelector('[data-ai-local-pill]');
    if (localPill) {
      localPill.className = `pill ${localReady ? 'green' : ''}`;
      localPill.innerHTML = `${icon(localReady ? 'check' : 'monitor', 9)} ${localReady ? 'Configured' : 'Setup needed'}`;
    }
  };
  aiProviderSelect?.addEventListener('change', updateAiPanels);
  root.querySelectorAll('[data-ai-local-url], [data-ai-local-model]').forEach((input) => {
    input.addEventListener('input', updateAiPanels);
  });
  updateAiPanels();

  const aiTestResult = root.querySelector('[data-ai-test-result]');
  aiTestResult?.addEventListener('click', (event) => {
    const chip = event.target.closest('[data-ai-use-model]');
    if (!chip) return;
    const input = root.querySelector('[data-ai-local-model]');
    if (input) input.value = chip.dataset.aiUseModel;
    save({ ai: { localModel: chip.dataset.aiUseModel } });
    updateAiPanels();
  });

  root.querySelector('[data-ai-test]')?.addEventListener('click', async (event) => {
    const button = event.currentTarget;
    const baseUrl = root.querySelector('[data-ai-local-url]')?.value.trim() || '';
    const model = root.querySelector('[data-ai-local-model]')?.value.trim() || '';
    setBusy(button, true, 'Testing…');
    if (aiTestResult) {
      aiTestResult.hidden = true;
      aiTestResult.className = 'integration-hint';
    }
    try {
      await save({ ai: { localBaseUrl: baseUrl, localModel: model } });
      const result = await window.snapx.ai.test({ provider: 'local', baseUrl, model });
      if (!aiTestResult) return;
      aiTestResult.hidden = false;
      aiTestResult.className = `integration-hint ${result.ok ? 'ok' : 'error'}`;
      if (result.ok) {
        const models = Array.isArray(result.models) ? result.models : [];
        aiTestResult.innerHTML = `${icon('check', 11)} ${escapeHtml(result.message || 'Connected.')}${models.length ? `<span class="ai-test-models">${models.map((id) => `<button class="chip" data-ai-use-model="${escapeHtml(id)}" type="button">${escapeHtml(id)}</button>`).join('')}</span>` : ''}`;
        updateAiPanels();
      } else {
        aiTestResult.innerHTML = `${icon('alert', 11)} ${escapeHtml(result.message || 'Could not reach the local server.')}`;
      }
    } catch (error) {
      if (aiTestResult) {
        aiTestResult.hidden = false;
        aiTestResult.className = 'integration-hint error';
        aiTestResult.innerHTML = `${icon('alert', 11)} ${escapeHtml(error.message || 'Could not reach the local server.')}`;
      }
    } finally {
      setBusy(button, false);
    }
  });

  root.querySelectorAll('[data-ai-preset]').forEach((button) => {
    button.addEventListener('click', async () => {
      const preset = button.dataset.aiPreset;
      const url = preset === 'lmstudio' ? 'http://127.0.0.1:1234/v1' : 'http://127.0.0.1:11434/v1';
      const urlInput = root.querySelector('[data-ai-local-url]');
      const modelInput = root.querySelector('[data-ai-local-model]');
      if (urlInput) urlInput.value = url;
      if (modelInput && preset === 'ollama' && !modelInput.value.trim()) modelInput.value = 'llava';
      await save({ ai: { localBaseUrl: url, ...(modelInput?.value.trim() ? { localModel: modelInput.value.trim() } : {}) } });
      updateAiPanels();
      if (modelInput && !modelInput.value.trim()) modelInput.focus();
      toast(preset === 'ollama' ? 'Ollama address filled in' : 'LM Studio address filled in', {
        type: 'success',
        detail: 'Enter the vision model you have loaded, then test the connection.'
      });
    });
  });

  root.querySelector('[data-open-drive]')?.addEventListener('click', () => window.snapx.app.openExternal('https://drive.google.com/drive/my-drive'));
  root.querySelectorAll('[data-reveal-library]').forEach((button) => button.addEventListener('click', () => {
    const path = state.stats.path || state.info?.paths?.gallery;
    if (path) window.snapx.app.openPath(path);
  }));
  root.querySelectorAll('[data-open-videos]').forEach((button) => button.addEventListener('click', () => {
    if (state.info?.paths?.recordings) window.snapx.app.openPath(state.info.paths.recordings);
  }));
  root.querySelector('[data-open-userdata]')?.addEventListener('click', () => {
    if (state.info?.paths?.userData) window.snapx.app.openPath(state.info.paths.userData);
  });

  root.querySelector('[data-clear-library]')?.addEventListener('click', async () => {
    if (!state.gallery.length) {
      toast('Your library is already empty', { type: 'info' });
      return;
    }
    const yes = await confirmDialog({
      title: 'Clear your local library?',
      message: `Delete all ${state.gallery.length} user captures and thumbnails. This cannot be undone. The six curated samples stay.`,
      confirmLabel: 'Clear library',
      danger: true
    });
    if (!yes) return;
    try {
      const count = await window.snapx.gallery.clear();
      await ctx.refreshGallery({ silent: true });
      toast(`Cleared ${count} capture${count === 1 ? '' : 's'}`, { type: 'success' });
      ctx.navigate('settings', { section: 'storage' });
    } catch (error) {
      toast(error.message || 'Could not clear library', { type: 'error' });
    }
  });

  root.querySelector('[data-edit-profile]')?.addEventListener('click', () => {
    const current = state.settings?.profile?.name || 'Maya Chen';
    const modal = openModal({
      title: 'Edit workspace profile',
      subtitle: 'This name is only stored locally.',
      size: 'sm',
      content: `<div class="field"><label class="field-label">Display name</label><input class="input" data-profile-name value="${escapeHtml(current)}" maxlength="40"></div>`,
      footer: `<button class="btn btn-secondary" data-cancel-profile type="button">Cancel</button><button class="btn btn-primary" data-save-profile type="button">Save profile</button>`
    });
    modal.modal.querySelector('[data-cancel-profile]').addEventListener('click', () => modal.close());
    modal.modal.querySelector('[data-save-profile]').addEventListener('click', async () => {
      const name = modal.modal.querySelector('[data-profile-name]').value.trim() || 'Maya Chen';
      await save({ profile: { name } });
      modal.close();
      toast('Profile updated', { type: 'success' });
      ctx.navigate('settings', { section: 'general' });
    });
  });

  root.querySelector('[data-reset-settings]')?.addEventListener('click', async () => {
    const yes = await confirmDialog({ title: 'Restore default settings?', message: 'Themes, capture options, shortcuts and behavior return to factory defaults. Your captures and keys are not deleted.', confirmLabel: 'Restore defaults' });
    if (!yes) return;
    const defaults = {
      theme: 'royal',
      capture: { mode: 'region', delay: 0, displayId: null, includeCursor: true, copyAfterCapture: true, openEditor: false, sound: true, format: 'png', quality: 95 },
      behavior: { launchAtLogin: false, minimizeToTray: true, closeToTray: false, autoSave: true, notify: true },
      ui: { reduceMotion: false, acrylic: true, cornerRadius: 22, density: 'comfortable' },
      shortcuts: { region: 'CommandOrControl+Shift+1', full: 'CommandOrControl+Shift+2', window: 'CommandOrControl+Shift+3', toolbar: 'CommandOrControl+Shift+4', clip10: 'CommandOrControl+Shift+5', clip30: 'CommandOrControl+Shift+6', autoMark: 'CommandOrControl+Shift+7' },
      autoclip: { bufferSeconds: 60, preRollSeconds: 15, postRollSeconds: 15, sensitivity: 'balanced', detectAudio: true, detectLoud: true, autoSave: true, game: '' },
      samplesHidden: false,
      floatingToolbar: false
    };
    await save(defaults);
    toast('Settings restored to defaults', { type: 'success' });
    ctx.navigate('settings', { section: 'general' });
  });

  root.querySelectorAll('[data-open-link]').forEach((button) => {
    button.addEventListener('click', () => window.snapx.app.openExternal(button.dataset.openLink));
  });
  root.querySelector('[data-open-github]')?.addEventListener('click', () => window.snapx.app.openExternal('https://github.com/yougyougo017-png/SnapX-Pro'));
  root.querySelector('[data-check-updates]')?.addEventListener('click', () => {
    root.querySelector('[data-update-card]')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    const check = root.querySelector('[data-update-check]');
    if (check && !check.hidden && !check.disabled) check.click();
  });

  hydrateUpdateCard(root, ctx);
}
