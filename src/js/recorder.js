import {
  openModal,
  toast,
  escapeHtml,
  formatBytes,
  confirmDialog,
  downloadDataUrl,
  acceleratorLabel
} from './ui.js';
import { icon } from './icons.js';
import { state } from './state.js';
import { GIFEncoder, quantize, applyPalette } from '../vendor/gifenc.esm.js';
import { WebmClipBuffer } from './webm-clip.js';
import {
  AUTO_BUFFER_OPTIONS,
  AUTO_EVENT_LABELS,
  AUTO_ROLL_OPTIONS,
  AUTO_SENSITIVITY_OPTIONS,
  AudioEventDetector,
  autoTriggerLabel,
  confidenceLabel,
  normalizeAutoclipSettings
} from './auto-events.js';

function formatDuration(ms) {
  const total = Math.floor(ms / 1000);
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const seconds = total % 60;
  if (hours > 0) {
    return `${hours}:${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
  }
  const tenths = Math.floor((ms % 1000) / 100);
  return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}.${tenths}`;
}

function formatDurationShort(ms) {
  const total = Math.max(0, Math.floor(ms / 1000));
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const seconds = total % 60;
  return hours > 0
    ? `${hours}:${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`
    : `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
}

function formatChapterTime(ms) {
  return formatDurationShort(ms);
}

function supportedMime(hasAudio) {
  const candidates = hasAudio
    ? [
      'video/webm;codecs=vp9,opus',
      'video/webm;codecs=vp8,opus',
      'video/webm;codecs=vp9',
      'video/webm;codecs=vp8',
      'video/webm'
    ]
    : [
      'video/webm;codecs=vp9',
      'video/webm;codecs=vp8',
      'video/webm'
    ];
  return candidates.find((mime) => window.MediaRecorder?.isTypeSupported(mime)) || 'video/webm';
}

function blobToDataUrl(blob) {
  // Codec lists like "video/webm;codecs=vp9,opus" contain a comma, which data-URL
  // parsers treat as the payload separator. Use a generic type for the preview URL;
  // the codecs are still declared inside the WebM container itself.
  const safeType = /^video\/webm/i.test(blob.type) ? 'video/webm' : blob.type;
  const safeBlob = safeType === blob.type ? blob : new Blob([blob], { type: safeType });
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error('Could not read recording'));
    reader.readAsDataURL(safeBlob);
  });
}

function roundRectPath(ctx, x, y, width, height, radius) {
  const r = Math.max(0, Math.min(radius, width / 2, height / 2));
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + width - r, y);
  ctx.quadraticCurveTo(x + width, y, x + width, y + r);
  ctx.lineTo(x + width, y + height - r);
  ctx.quadraticCurveTo(x + width, y + height, x + width - r, y + height);
  ctx.lineTo(x + r, y + height);
  ctx.quadraticCurveTo(x, y + height, x, y + height - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

function readNumber(key, fallback) {
  const value = Number(localStorage.getItem(key));
  return Number.isFinite(value) ? value : fallback;
}

export async function openRecorder(ctx, initialMode = 'video') {
  let displays = [];
  try {
    displays = await window.snapx.capture.displays();
  } catch {
    displays = [];
  }
  if (!displays.length) {
    toast('No displays available for recording', { type: 'error' });
    return;
  }

  let mode = initialMode === 'gif' ? 'gif' : initialMode === 'auto' ? 'auto' : 'video';
  let stream = null;
  let micStream = null;
  let webcamStream = null;
  let recordStream = null;
  let compositeStream = null;
  let compositeCanvas = null;
  let compositeContext = null;
  let compositeActive = false;
  let compositeTimer = null;
  let recorder = null;
  let chunks = [];
  let diskSession = null;
  let chunkChain = Promise.resolve();
  let diskMonitor = null;
  let diskWarned = false;
  let diskWriteError = null;
  let recordingTitle = '';
  let gifFrames = [];
  let gifTimer = null;
  let timer = null;
  let meterTimer = null;
  let startedAt = 0;
  let pausedAt = 0;
  let pausedTotal = 0;
  let paused = false;
  let recording = false;
  let finishing = false;
  let gifCanvas = null;
  let gifContext = null;
  let frameDelay = 0;
  let sourceWidth = 0;
  let sourceHeight = 0;
  let savedResult = null;
  let displayInfo = null;
  let inputUnsubscribe = null;
  let audioContext = null;
  let audioDestination = null;
  let micGainNode = null;
  let systemGainNode = null;
  let micAnalyser = null;
  let systemAnalyser = null;
  let clickBursts = [];
  let keystrokes = [];
  let chapters = [];
  let webcamVideo = null;
  let clipBuffer = null;
  let clipSaving = false;
  let clipUnsubscribe = null;
  let lastClipSecond = -1;
  let autoSettings = normalizeAutoclipSettings(state.settings?.autoclip || {});
  let autoSystemDetector = null;
  let autoMicDetector = null;
  let autoPending = null;
  let autoSaving = false;
  let autoSaveChain = Promise.resolve();
  let autoFeedItems = [];
  let autoFeedSerial = 0;
  let autoMarkUnsubscribe = null;
  const autoSessionId = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;

  let micPreferred = localStorage.getItem('snapx.micEnabled') === 'true';
  let systemPreferred = localStorage.getItem('snapx.systemAudioEnabled') === 'true';
  let noisePreferred = localStorage.getItem('snapx.noiseSuppression') !== 'false';
  let webcamPreferred = localStorage.getItem('snapx.webcamEnabled') === 'true';
  let webcamPosition = localStorage.getItem('snapx.webcamPosition') || 'br';
  let webcamSize = readNumber('snapx.webcamSize', 22);
  let webcamShape = localStorage.getItem('snapx.webcamShape') || 'circle';
  let webcamMirror = localStorage.getItem('snapx.webcamMirror') !== 'false';
  let webcamDeviceId = localStorage.getItem('snapx.webcamDevice') || '';
  let clickPreferred = localStorage.getItem('snapx.clickEffects') === 'true';
  let keysPreferred = localStorage.getItem('snapx.keystrokeDisplay') === 'true';
  let micGain = readNumber('snapx.micGain', 100);
  let systemGain = readNumber('snapx.systemGain', 100);
  webcamSize = Math.max(12, Math.min(36, Math.round(webcamSize)));
  if (!['br', 'bl', 'tr', 'tl'].includes(webcamPosition)) webcamPosition = 'br';
  if (!['circle', 'rounded'].includes(webcamShape)) webcamShape = 'circle';
  micGain = Math.max(0, Math.min(200, Math.round(micGain)));
  systemGain = Math.max(0, Math.min(200, Math.round(systemGain)));

  const VIDEO_FPS_OPTIONS = [
    ['120', '120 fps · Extreme'],
    ['60', '60 fps · Ultra smooth'],
    ['30', '30 fps · Smooth'],
    ['24', '24 fps · Cinematic']
  ];
  const GIF_FPS_OPTIONS = [
    ['15', '15 fps · Smooth'],
    ['12', '12 fps · Balanced'],
    ['10', '10 fps · Small file']
  ];
  const VIDEO_BITRATES = { high: 12_000_000, balanced: 7_000_000, small: 3_500_000, auto: 4_000_000 };
  const GIF_WIDTHS = { large: 1080, medium: 760, small: 480 };
  const GIF_COLORS = { large: 256, medium: 128, small: 64 };
  const VIDEO_QUALITY_LABELS = { high: 'High · 12 Mbps', balanced: 'Balanced · 7 Mbps', small: 'Compact · 3.5 Mbps' };
  const AUTO_QUALITY_LABELS = { auto: 'AutoClip · 720p · 4 Mbps', small: 'Compact · 720p · 3.5 Mbps' };
  const GIF_QUALITY_LABELS = { large: 'Large · 1080 px', medium: 'Medium · 760 px', small: 'Small · 480 px' };
  const shortcutKeys = (name, fallback) => String(state.settings?.shortcuts?.[name] || fallback)
    .split('+')
    .map((part) => `<kbd>${escapeHtml(acceleratorLabel(part))}</kbd>`)
    .join('+');
  const clip10Keys = shortcutKeys('clip10', 'CommandOrControl+Shift+5');
  const clip30Keys = shortcutKeys('clip30', 'CommandOrControl+Shift+6');
  const autoMarkKeys = shortcutKeys('autoMark', 'CommandOrControl+Shift+7');
  const autoBufferOptions = AUTO_BUFFER_OPTIONS
    .map((option) => `<option value="${option.seconds}" ${option.seconds === autoSettings.bufferSeconds ? 'selected' : ''}>${option.label}</option>`)
    .join('');
  const autoSensitivityOptions = AUTO_SENSITIVITY_OPTIONS
    .map((option) => `<option value="${option.id}" ${option.id === autoSettings.sensitivity ? 'selected' : ''}>${option.label}</option>`)
    .join('');
  const autoRollOptions = (selected) => AUTO_ROLL_OPTIONS
    .map((seconds) => `<option value="${seconds}" ${seconds === selected ? 'selected' : ''}>${seconds}s</option>`)
    .join('');
  const autoEventOptions = AUTO_EVENT_LABELS
    .map((label) => `<option value="${escapeHtml(label)}">${escapeHtml(label)}</option>`)
    .join('');

  const modal = openModal({
    title: initialMode === 'gif' ? 'Record a GIF' : initialMode === 'auto' ? 'AutoClip watcher' : 'Record your screen',
    subtitle: initialMode === 'auto'
      ? 'A local rolling buffer that saves highlights when the action spikes.'
      : 'Crisp, local-first recording. Nothing leaves your device.',
    size: 'xl',
    className: 'recorder-modal',
    dismissible: true,
    content: `
      <div class="recorder-layout">
        <div class="recorder-stage" data-recorder-stage>
          <video class="recorder-video" autoplay muted playsinline></video>
          <video class="recorder-webcam-preview" data-recorder-webcam-preview autoplay muted playsinline hidden></video>
          <div class="recorder-placeholder" data-recorder-placeholder>
            <div class="recorder-placeholder-orb">${icon('video', 26)}</div>
            <b>Ready when you are</b>
            <span data-recorder-placeholder-copy>Choose a display, then start recording.</span>
            <div class="recorder-shortcuts"><span><kbd>${acceleratorLabel(state.settings?.shortcuts?.toolbar || 'CommandOrControl+Shift+4')}</kbd> toolbar</span><span><kbd>Esc</kbd> stop</span></div>
          </div>
          <div class="recorder-live" data-recorder-live hidden>
            <span class="rec-dot"></span>
            <b data-recorder-timer>00:00.0</b>
            <span data-recorder-res>—</span>
          </div>
          <div class="recorder-paused" data-recorder-paused hidden>${icon('pause', 14)} Paused · nothing is being recorded</div>
          <div class="recorder-frame"></div>
        </div>
        <aside class="recorder-side">
          <div class="segmented recorder-mode-switch" data-recorder-mode>
            <button type="button" data-mode="video" class="${mode === 'video' ? 'active' : ''}">${icon('video', 13)} Video</button>
            <button type="button" data-mode="gif" class="${mode === 'gif' ? 'active' : ''}">${icon('gif', 13)} GIF</button>
            <button type="button" data-mode="replay" class="${mode === 'replay' ? 'active' : ''}">${icon('history', 13)} Replay</button>
            <button type="button" data-mode="auto" class="${mode === 'auto' ? 'active' : ''}">${icon('sparkle', 13)} AutoClip</button>
          </div>
          <div class="field">
            <label class="field-label">Display</label>
            <select class="select" data-recorder-display>
              ${displays.map((display) => `<option value="${display.id}" ${display.primary ? 'selected' : ''}>${escapeHtml(display.label || 'Display')} · ${display.size.width} × ${display.size.height}</option>`).join('')}
            </select>
          </div>
          <div class="recorder-form-row">
            <div class="field">
              <label class="field-label">Frame rate</label>
              <select class="select" data-recorder-fps></select>
            </div>
            <div class="field">
              <label class="field-label">Quality</label>
              <select class="select" data-recorder-quality></select>
            </div>
          </div>

          <details class="recorder-studio" open>
            <summary>${icon('sliders', 13)} Studio controls <span class="badge accent">NEW</span></summary>
            <div class="recorder-studio-body">
              <div class="recorder-section-label">Webcam overlay</div>
              <button class="recorder-toggle compact ${webcamPreferred ? 'on' : ''}" data-recorder-webcam type="button" aria-pressed="${webcamPreferred ? 'true' : 'false'}">
                <span class="recorder-toggle-icon">${icon('camera', 14)}</span>
                <span><b>Webcam overlay</b><small>Bubble your camera into the recording</small></span>
                <span class="switch toggle" aria-hidden="true"></span>
              </button>
              <div class="recorder-webcam-options" data-webcam-options ${webcamPreferred ? '' : 'hidden'}>
                <select class="select" data-recorder-camera aria-label="Camera">
                  <option value="">Default camera</option>
                </select>
                <div class="recorder-form-row">
                  <select class="select" data-recorder-webcam-position aria-label="Webcam position">
                    <option value="br" ${webcamPosition === 'br' ? 'selected' : ''}>Bottom right</option>
                    <option value="bl" ${webcamPosition === 'bl' ? 'selected' : ''}>Bottom left</option>
                    <option value="tr" ${webcamPosition === 'tr' ? 'selected' : ''}>Top right</option>
                    <option value="tl" ${webcamPosition === 'tl' ? 'selected' : ''}>Top left</option>
                  </select>
                  <select class="select" data-recorder-webcam-shape aria-label="Webcam shape">
                    <option value="circle" ${webcamShape === 'circle' ? 'selected' : ''}>Circle</option>
                    <option value="rounded" ${webcamShape === 'rounded' ? 'selected' : ''}>Rounded</option>
                  </select>
                </div>
                <label class="recorder-range-row">
                  <span>Size</span>
                  <input class="slider" type="range" min="12" max="36" step="1" value="${webcamSize}" data-recorder-webcam-size>
                  <b data-webcam-size-label>${webcamSize}%</b>
                </label>
                <button class="recorder-mini-toggle ${webcamMirror ? 'on' : ''}" data-recorder-webcam-mirror type="button" aria-pressed="${webcamMirror ? 'true' : 'false'}">${icon('rotate', 11)} Mirror camera</button>
              </div>

              <div class="recorder-section-label">Audio mixer</div>
              <div class="recorder-audio-row">
                <div class="recorder-audio-head">
                  <span class="recorder-toggle-icon">${icon('mic', 14)}</span>
                  <div class="recorder-audio-copy"><b>Microphone</b><small data-audio-mic-status>Off</small></div>
                  <button class="toggle ${micPreferred ? 'on' : ''}" data-recorder-mic type="button" aria-label="Microphone" aria-pressed="${micPreferred ? 'true' : 'false'}"></button>
                </div>
                <div class="recorder-audio-controls">
                  <input class="slider recorder-gain" type="range" min="0" max="200" step="5" value="${micGain}" data-audio-mic-gain aria-label="Microphone volume">
                  <div class="recorder-meter"><i data-audio-mic-meter></i></div>
                </div>
              </div>
              <div class="recorder-audio-row">
                <div class="recorder-audio-head">
                  <span class="recorder-toggle-icon">${icon('volume', 14)}</span>
                  <div class="recorder-audio-copy"><b>System audio</b><small data-audio-system-status>Off</small></div>
                  <button class="toggle ${systemPreferred ? 'on' : ''}" data-recorder-system type="button" aria-label="System audio" aria-pressed="${systemPreferred ? 'true' : 'false'}"></button>
                </div>
                <div class="recorder-audio-controls">
                  <input class="slider recorder-gain" type="range" min="0" max="200" step="5" value="${systemGain}" data-audio-system-gain aria-label="System audio volume">
                  <div class="recorder-meter"><i data-audio-system-meter></i></div>
                </div>
              </div>
              <button class="recorder-toggle compact ${noisePreferred ? 'on' : ''}" data-recorder-noise type="button" aria-pressed="${noisePreferred ? 'true' : 'false'}">
                <span class="recorder-toggle-icon">${icon('sparkle', 14)}</span>
                <span><b>Noise suppression</b><small>Clean up microphone hiss and room tone</small></span>
                <span class="switch toggle" aria-hidden="true"></span>
              </button>

              <div class="recorder-section-label">Input effects</div>
              <button class="recorder-toggle compact ${clickPreferred ? 'on' : ''}" data-recorder-clicks type="button" aria-pressed="${clickPreferred ? 'true' : 'false'}">
                <span class="recorder-toggle-icon">${icon('mouse', 14)}</span>
                <span><b>Mouse click effects</b><small>Show a ripple wherever you click</small></span>
                <span class="switch toggle" aria-hidden="true"></span>
              </button>
              <button class="recorder-toggle compact ${keysPreferred ? 'on' : ''}" data-recorder-keys type="button" aria-pressed="${keysPreferred ? 'true' : 'false'}">
                <span class="recorder-toggle-icon">${icon('keyboard', 14)}</span>
                <span><b>Keystroke display</b><small>Show shortcuts as you type them</small></span>
                <span class="switch toggle" aria-hidden="true"></span>
              </button>
              <div class="recorder-note">${icon('lock', 12)} Global clicks and keys are captured only while recording, only when these effects are on, and never leave this device.</div>

              <div class="recorder-section-label">Output</div>
              <button class="recorder-toggle compact" data-recorder-virtual-camera type="button" disabled aria-disabled="true">
                <span class="recorder-toggle-icon">${icon('virtualCamera', 14)}</span>
                <span><b>Virtual camera <span class="badge">Driver required</span></b><small>Use SnapX as a camera in meeting apps</small></span>
                <span class="switch toggle" aria-hidden="true"></span>
              </button>
              <div class="recorder-note">A true virtual camera needs a signed system camera driver, which SnapX does not install. Share your screen or window in Zoom, Meet, or Teams for now.</div>
            </div>
          </details>

          <div class="recorder-chapters" data-recorder-chapters>
            <div class="recorder-chapters-head">
              <span>${icon('bookmark', 12)} Chapters</span>
              <span class="pill" data-chapter-count>0</span>
            </div>
            <div class="recorder-chapter-form">
              <input class="input" data-chapter-name placeholder="Name this chapter…" maxlength="48" autocomplete="off">
              <button class="btn btn-secondary btn-sm" data-chapter-add type="button" disabled>Add</button>
            </div>
            <div class="recorder-chapter-list" data-chapter-list><span class="recorder-empty">No chapters yet</span></div>
          </div>

          <div class="recorder-clips" data-recorder-clips hidden>
            <div class="recorder-clips-head">
              <span>${icon('history', 12)} Clip the last</span>
              <span class="pill gold" data-clip-status>Buffering…</span>
            </div>
            <div class="recorder-clip-buttons">
              <button class="btn btn-secondary btn-sm" data-clip-save="10" type="button">${icon('timer', 12)} 10 seconds</button>
              <button class="btn btn-secondary btn-sm" data-clip-save="30" type="button">${icon('history', 12)} 30 seconds</button>
            </div>
            <div class="recorder-clip-hint">${icon('keyboard', 11)} ${clip10Keys} last 10s · ${clip30Keys} last 30s — works while minimized.</div>
          </div>

          <div class="recorder-autoclip" data-recorder-autoclip hidden>
            <div class="recorder-clips-head">
              <span>${icon('sparkle', 12)} AutoClip</span>
              <span class="pill gold" data-auto-status>Ready</span>
            </div>
            <div class="recorder-auto-grid">
              <label class="recorder-auto-field"><span>Buffer</span><select class="select" data-auto-buffer>${autoBufferOptions}</select></label>
              <label class="recorder-auto-field"><span>Sensitivity</span><select class="select" data-auto-sensitivity>${autoSensitivityOptions}</select></label>
            </div>
            <div class="recorder-auto-grid">
              <label class="recorder-auto-field"><span>Before event</span><select class="select" data-auto-before>${autoRollOptions(autoSettings.preRollSeconds)}</select></label>
              <label class="recorder-auto-field"><span>After event</span><select class="select" data-auto-after>${autoRollOptions(autoSettings.postRollSeconds)}</select></label>
            </div>
            <div class="recorder-auto-toggles">
              <button class="recorder-mini-toggle ${autoSettings.detectAudio ? 'on' : ''}" data-auto-audio type="button" aria-pressed="${autoSettings.detectAudio}">${icon('audioWave', 11)} Audio spikes</button>
              <button class="recorder-mini-toggle ${autoSettings.detectLoud ? 'on' : ''}" data-auto-loud type="button" aria-pressed="${autoSettings.detectLoud}">${icon('volume', 11)} Reactions</button>
              <button class="recorder-mini-toggle ${autoSettings.autoSave ? 'on' : ''}" data-auto-autosave type="button" aria-pressed="${autoSettings.autoSave}">${icon('bolt', 11)} Auto-save</button>
            </div>
            <div class="recorder-auto-mark">
              <select class="select" data-auto-label>${autoEventOptions}</select>
              <button class="btn btn-secondary btn-sm" data-auto-mark type="button">${icon('bookmark', 12)} Save</button>
            </div>
            <input class="input" data-auto-custom placeholder="Custom event label (optional)" maxlength="48" autocomplete="off">
            <input class="input" data-auto-game placeholder="Game or session label" maxlength="60" autocomplete="off" value="${escapeHtml(autoSettings.game)}">
            <div class="recorder-auto-feed" data-auto-feed><span class="recorder-empty">No events yet</span></div>
            <div class="recorder-clip-hint">${icon('keyboard', 11)} ${autoMarkKeys} mark highlight · 720p motion capture · local detection only.</div>
          </div>

          <div class="recorder-summary">
            <div><span>Format</span><b data-recorder-format>WebM · VP9</b></div>
            <div><span>Audio</span><b data-recorder-audio>Microphone off</b></div>
            <div><span>Effects</span><b data-recorder-effects>Clean frame</b></div>
            <div><span>Quality</span><b data-recorder-quality-label>High · local</b></div>
            <div><span>Disk</span><b data-recorder-disk>Checking…</b></div>
          </div>
          <div class="recorder-actions">
            <button class="btn btn-primary btn-lg btn-block" data-recorder-start type="button">${icon('record', 16)} Start recording</button>
            <div class="recorder-stop-row">
              <button class="btn btn-secondary btn-lg" data-recorder-pause type="button" hidden>${icon('pause', 15)} Pause</button>
              <button class="btn btn-secondary btn-lg" data-recorder-chapter-quick type="button" hidden>${icon('bookmark', 15)} Chapter</button>
              <button class="btn btn-danger btn-lg" data-recorder-stop type="button" hidden>${icon('stop', 15)} Stop &amp; save</button>
            </div>
            <button class="btn btn-secondary btn-block" data-recorder-cancel type="button">Cancel</button>
          </div>
          <div class="recorder-note">${icon('lock', 12)} Recordings stream straight to your Videos folder — no time limit and no memory ceiling.</div>
        </aside>
      </div>
    `,
    onClose: async () => {
      if (recording) {
        await stopRecording(false);
      }
      cleanupStream();
      stopWebcamStream();
    }
  });

  const stage = modal.modal.querySelector('[data-recorder-stage]');
  const videoEl = modal.modal.querySelector('.recorder-video');
  const webcamPreview = modal.modal.querySelector('[data-recorder-webcam-preview]');
  const placeholder = modal.modal.querySelector('[data-recorder-placeholder]');
  const live = modal.modal.querySelector('[data-recorder-live]');
  const timerEl = modal.modal.querySelector('[data-recorder-timer]');
  const resEl = modal.modal.querySelector('[data-recorder-res]');
  const startBtn = modal.modal.querySelector('[data-recorder-start]');
  const stopBtn = modal.modal.querySelector('[data-recorder-stop]');
  const pauseBtn = modal.modal.querySelector('[data-recorder-pause]');
  const chapterQuickBtn = modal.modal.querySelector('[data-recorder-chapter-quick]');
  const cancelBtn = modal.modal.querySelector('[data-recorder-cancel]');
  const pausedEl = modal.modal.querySelector('[data-recorder-paused]');
  const formatEl = modal.modal.querySelector('[data-recorder-format]');
  const audioEl = modal.modal.querySelector('[data-recorder-audio]');
  const effectsEl = modal.modal.querySelector('[data-recorder-effects]');
  const qualityLabelEl = modal.modal.querySelector('[data-recorder-quality-label]');
  const diskEl = modal.modal.querySelector('[data-recorder-disk]');
  const displaySelect = modal.modal.querySelector('[data-recorder-display]');
  const fpsSelect = modal.modal.querySelector('[data-recorder-fps]');
  const qualitySelect = modal.modal.querySelector('[data-recorder-quality]');
  const micToggle = modal.modal.querySelector('[data-recorder-mic]');
  const systemToggle = modal.modal.querySelector('[data-recorder-system]');
  const noiseToggle = modal.modal.querySelector('[data-recorder-noise]');
  const webcamToggle = modal.modal.querySelector('[data-recorder-webcam]');
  const webcamOptions = modal.modal.querySelector('[data-webcam-options]');
  const cameraSelect = modal.modal.querySelector('[data-recorder-camera]');
  const webcamPositionSelect = modal.modal.querySelector('[data-recorder-webcam-position]');
  const webcamShapeSelect = modal.modal.querySelector('[data-recorder-webcam-shape]');
  const webcamSizeSlider = modal.modal.querySelector('[data-recorder-webcam-size]');
  const webcamSizeLabel = modal.modal.querySelector('[data-webcam-size-label]');
  const webcamMirrorToggle = modal.modal.querySelector('[data-recorder-webcam-mirror]');
  const clickToggle = modal.modal.querySelector('[data-recorder-clicks]');
  const keysToggle = modal.modal.querySelector('[data-recorder-keys]');
  const micStatus = modal.modal.querySelector('[data-audio-mic-status]');
  const systemStatus = modal.modal.querySelector('[data-audio-system-status]');
  const micGainSlider = modal.modal.querySelector('[data-audio-mic-gain]');
  const systemGainSlider = modal.modal.querySelector('[data-audio-system-gain]');
  const micMeter = modal.modal.querySelector('[data-audio-mic-meter]');
  const systemMeter = modal.modal.querySelector('[data-audio-system-meter]');
  const chaptersSection = modal.modal.querySelector('[data-recorder-chapters]');
  const chapterName = modal.modal.querySelector('[data-chapter-name]');
  const chapterAddBtn = modal.modal.querySelector('[data-chapter-add]');
  const chapterList = modal.modal.querySelector('[data-chapter-list]');
  const chapterCount = modal.modal.querySelector('[data-chapter-count]');
  const modeSwitch = modal.modal.querySelector('[data-recorder-mode]');
  const clipsPanel = modal.modal.querySelector('[data-recorder-clips]');
  const clipStatusEl = modal.modal.querySelector('[data-clip-status]');
  const clipButtons = [...modal.modal.querySelectorAll('[data-clip-save]')];
  const autoPanel = modal.modal.querySelector('[data-recorder-autoclip]');
  const autoStatusEl = modal.modal.querySelector('[data-auto-status]');
  const autoBufferSelect = modal.modal.querySelector('[data-auto-buffer]');
  const autoSensitivitySelect = modal.modal.querySelector('[data-auto-sensitivity]');
  const autoBeforeSelect = modal.modal.querySelector('[data-auto-before]');
  const autoAfterSelect = modal.modal.querySelector('[data-auto-after]');
  const autoAudioToggle = modal.modal.querySelector('[data-auto-audio]');
  const autoLoudToggle = modal.modal.querySelector('[data-auto-loud]');
  const autoSaveToggle = modal.modal.querySelector('[data-auto-autosave]');
  const autoLabelSelect = modal.modal.querySelector('[data-auto-label]');
  const autoCustomInput = modal.modal.querySelector('[data-auto-custom]');
  const autoGameInput = modal.modal.querySelector('[data-auto-game]');
  const autoMarkBtn = modal.modal.querySelector('[data-auto-mark]');
  const autoFeedEl = modal.modal.querySelector('[data-auto-feed]');
  const placeholderCopy = modal.modal.querySelector('[data-recorder-placeholder-copy]');

  webcamVideo = document.createElement('video');
  webcamVideo.autoplay = true;
  webcamVideo.muted = true;
  webcamVideo.playsInline = true;
  webcamVideo.setAttribute('aria-hidden', 'true');
  webcamVideo.style.cssText = 'position:fixed;left:-9999px;top:-9999px;width:2px;height:2px;opacity:0;pointer-events:none;';
  document.body.appendChild(webcamVideo);

  function fillSelect(select, options, preferred) {
    select.innerHTML = options.map(([value, label]) => `<option value="${value}" ${value === preferred ? 'selected' : ''}>${label}</option>`).join('');
  }

  function startButtonMarkup() {
    if (mode === 'gif') return `${icon('gif', 16)} Start GIF`;
    if (mode === 'replay') return `${icon('history', 16)} Start replay buffer`;
    if (mode === 'auto') return `${icon('sparkle', 16)} Start AutoClip`;
    return `${icon('record', 16)} Start recording`;
  }

  function setClipStatus(text, tone = 'gold') {
    if (!clipStatusEl) return;
    clipStatusEl.textContent = text;
    clipStatusEl.className = `pill ${tone}`;
  }

  function updateClipStatus() {
    if (!recording || !clipBuffer || mode === 'gif') return;
    const elapsed = activeElapsed();
    const second = Math.min(30, Math.floor(elapsed / 1000));
    if (second === lastClipSecond) return;
    lastClipSecond = second;
    setClipStatus(
      elapsed >= 30000 ? 'Last 30s ready' : `Buffering ${second}s`,
      elapsed >= 30000 ? 'green' : 'gold'
    );
  }

  function resetClipPanel() {
    if (!clipsPanel) return;
    clipsPanel.hidden = true;
    clipSaving = false;
    lastClipSecond = -1;
    setClipStatus('Buffering…', 'gold');
    clipButtons.forEach((button) => { button.disabled = false; });
  }

  function setAutoStatus(text, tone = 'gold') {
    if (!autoStatusEl) return;
    autoStatusEl.textContent = text;
    autoStatusEl.className = `pill ${tone}`;
  }

  function syncAutoControls() {
    if (autoBufferSelect) autoBufferSelect.value = String(autoSettings.bufferSeconds);
    if (autoSensitivitySelect) autoSensitivitySelect.value = autoSettings.sensitivity;
    if (autoBeforeSelect) autoBeforeSelect.value = String(autoSettings.preRollSeconds);
    if (autoAfterSelect) autoAfterSelect.value = String(autoSettings.postRollSeconds);
    if (autoAudioToggle) {
      autoAudioToggle.classList.toggle('on', autoSettings.detectAudio);
      autoAudioToggle.setAttribute('aria-pressed', String(autoSettings.detectAudio));
    }
    if (autoLoudToggle) {
      autoLoudToggle.classList.toggle('on', autoSettings.detectLoud);
      autoLoudToggle.setAttribute('aria-pressed', String(autoSettings.detectLoud));
    }
    if (autoSaveToggle) {
      autoSaveToggle.classList.toggle('on', autoSettings.autoSave);
      autoSaveToggle.setAttribute('aria-pressed', String(autoSettings.autoSave));
    }
    if (autoGameInput && autoGameInput.value !== autoSettings.game) autoGameInput.value = autoSettings.game;
  }

  function persistAutoSettings() {
    if (!state.settings) return;
    state.settings.autoclip = { ...autoSettings };
    window.snapx.settings.update({ autoclip: autoSettings }).catch(() => {});
  }

  function commitAutoSettings(patch = {}) {
    autoSettings = normalizeAutoclipSettings({ ...autoSettings, ...patch });
    syncAutoControls();
    persistAutoSettings();
  }

  function updateAutoStatus() {
    if (!autoStatusEl || mode !== 'auto') return;
    if (!recording) {
      setAutoStatus('Ready', 'gold');
      return;
    }
    if (paused) {
      setAutoStatus('Paused · buffer held', 'gold');
      return;
    }
    if (autoPending) {
      const waiting = autoPending.manualSeconds ? 0 : autoSettings.postRollSeconds;
      setAutoStatus(waiting > 0 ? `Capturing ${waiting}s aftermath…` : 'Saving highlight…', 'gold');
      return;
    }
    if (autoSaving) {
      setAutoStatus('Saving highlight…', 'gold');
      return;
    }
    const elapsed = activeElapsed();
    const buffered = Math.min(autoSettings.bufferSeconds, Math.floor(elapsed / 1000));
    const audioLive = Boolean(micAnalyser || systemAnalyser);
    const audioNote = audioLive ? '' : ' · audio off';
    if (buffered >= autoSettings.bufferSeconds) {
      setAutoStatus(`Buffer ready · ${autoSettings.bufferSeconds}s${audioNote}`, 'green');
    } else {
      setAutoStatus(`Watching${audioNote} · ${buffered}s buffered`, 'gold');
    }
  }

  function autoStars(score) {
    const value = Math.max(0, Math.min(5, Math.round(Number(score) || 0)));
    return `${'★'.repeat(value)}${'☆'.repeat(5 - value)}`;
  }

  function renderAutoFeed() {
    if (!autoFeedEl) return;
    if (!autoFeedItems.length) {
      autoFeedEl.innerHTML = '<span class="recorder-empty">No events yet</span>';
      return;
    }
    autoFeedEl.innerHTML = autoFeedItems.map((item) => `
      <div class="recorder-auto-event" data-auto-feed-id="${item.id}">
        <span class="recorder-auto-dot ${escapeHtml(item.trigger)}"></span>
        <div><b>${escapeHtml(item.label)}</b><small>${escapeHtml(item.status)}</small></div>
        <span class="recorder-auto-stars" title="${escapeHtml(confidenceLabel(item.confidence))}">${autoStars(item.confidence)}</span>
      </div>
    `).join('');
  }

  function pushAutoFeed(event, status = 'Detected') {
    const id = ++autoFeedSerial;
    autoFeedItems.unshift({
      id,
      label: event.label || autoTriggerLabel(event.type),
      trigger: event.type || 'manual',
      confidence: Math.max(1, Math.min(5, Math.round(Number(event.confidence) || 3))),
      status
    });
    autoFeedItems = autoFeedItems.slice(0, 6);
    renderAutoFeed();
    return id;
  }

  function updateAutoFeedItem(id, status) {
    const item = autoFeedItems.find((entry) => entry.id === id);
    if (!item) return;
    item.status = status;
    renderAutoFeed();
  }

  function resetAutoPanel() {
    if (autoPending?.timer) clearTimeout(autoPending.timer);
    autoPending = null;
    autoSaving = false;
    autoFeedItems = [];
    renderAutoFeed();
    syncAutoControls();
    setAutoStatus('Ready', 'gold');
    if (autoPanel) autoPanel.hidden = mode !== 'auto';
  }

  function captureAutoThumbnail() {
    try {
      const source = compositeActive && compositeCanvas ? compositeCanvas : videoEl;
      const width = source?.videoWidth || source?.width || 0;
      const height = source?.videoHeight || source?.height || 0;
      if (!width || !height) return '';
      const ratio = Math.min(1, 480 / width);
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(2, Math.round(width * ratio));
      canvas.height = Math.max(2, Math.round(height * ratio));
      canvas.getContext('2d').drawImage(source, 0, 0, canvas.width, canvas.height);
      return canvas.toDataURL('image/jpeg', 0.72);
    } catch {
      return '';
    }
  }

  async function saveAutoPending(pending, { force = false } = {}) {
    if (!pending || !clipBuffer) return;
    if (!force && !recording) return;
    autoSaving = true;
    if (pending.feedId) updateAutoFeedItem(pending.feedId, 'Saving clip…');
    setAutoStatus('Saving highlight…', 'gold');
    try {
      const manualSeconds = pending.manualSeconds ? Math.max(2, Math.min(pending.manualSeconds, autoSettings.bufferSeconds)) : null;
      const total = manualSeconds || Math.min(autoSettings.bufferSeconds, pending.preSeconds + pending.postSeconds);
      const result = await clipBuffer.build(Math.max(2, total));
      if (!result.bytes?.length || result.durationMs < 800) {
        throw new Error('Wait for the rolling buffer to fill a little more.');
      }
      const afterMs = manualSeconds ? 0 : Math.round((pending.postSeconds || 0) * 1000);
      const eventOffset = manualSeconds
        ? result.durationMs
        : Math.max(0, Math.min(result.durationMs, Math.round(result.durationMs) - afterMs));
      const game = autoSettings.game.trim();
      const stamp = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
      const item = await window.snapx.autoclip.save({
        bytes: result.bytes,
        thumbnailDataUrl: pending.thumb || captureAutoThumbnail(),
        metadata: {
          title: `${pending.label}${game ? ` · ${game}` : ''} · ${stamp}`,
          durationMs: Math.round(result.durationMs),
          eventType: pending.trigger,
          eventLabel: pending.label,
          trigger: pending.trigger,
          confidence: pending.confidence,
          eventOffsetMs: eventOffset,
          beforeMs: eventOffset,
          afterMs: Math.max(0, Math.round(result.durationMs) - eventOffset),
          game,
          tags: [...new Set([
            pending.label,
            autoTriggerLabel(pending.trigger),
            game,
            pending.events?.length > 1 ? 'multi-event' : ''
          ].filter(Boolean))],
          width: Math.round(sourceWidth || 0),
          height: Math.round(sourceHeight || 0),
          sessionId: autoSessionId
        }
      });
      if (pending.feedId) updateAutoFeedItem(pending.feedId, 'Saved');
      window.dispatchEvent(new CustomEvent('snapx:autoclip-saved', { detail: item }));
      toast('AutoClip saved', {
        type: 'success',
        detail: `${confidenceLabel(pending.confidence)} · ${pending.label} · ${Math.max(1, Math.round(result.durationMs / 1000))}s`
      });
    } catch (error) {
      if (pending.feedId) updateAutoFeedItem(pending.feedId, 'Failed');
      toast('AutoClip save failed', { type: 'error', detail: error.message });
    } finally {
      autoSaving = false;
      updateAutoStatus();
    }
  }

  function queueAutoSave(pending, options = {}) {
    autoSaveChain = autoSaveChain
      .then(() => saveAutoPending(pending, options))
      .catch(() => {});
    return autoSaveChain;
  }

  function handleAutoDetected(event) {
    if (!recording || paused || mode !== 'auto' || !event) return;
    if (!autoSettings.autoSave) {
      pushAutoFeed(event, 'Detection only');
      setAutoStatus('Detection only · auto-save off', 'gold');
      return;
    }
    if (autoPending) {
      autoPending.events.push(event);
      autoPending.confidence = Math.max(autoPending.confidence, event.confidence);
      if (event.type === 'loud') {
        autoPending.trigger = 'loud';
        autoPending.label = 'Loud reaction';
      }
      if (event.confidence > (autoPending.thumbConfidence || 0)) {
        autoPending.thumb = captureAutoThumbnail();
        autoPending.thumbConfidence = event.confidence;
      }
      updateAutoFeedItem(autoPending.feedId, `Capturing · ${autoPending.events.length} signals`);
      return;
    }
    const feedId = pushAutoFeed(event, `Capturing ${autoSettings.postRollSeconds}s aftermath…`);
    const pending = {
      trigger: event.type === 'loud' ? 'loud' : 'audio',
      label: event.label,
      confidence: event.confidence,
      thumb: captureAutoThumbnail(),
      thumbConfidence: event.confidence,
      preSeconds: autoSettings.preRollSeconds,
      postSeconds: autoSettings.postRollSeconds,
      events: [event],
      feedId,
      manualSeconds: null,
      timer: null
    };
    autoPending = pending;
    updateAutoStatus();
    pending.timer = setTimeout(() => {
      if (autoPending === pending) autoPending = null;
      queueAutoSave(pending);
    }, autoSettings.postRollSeconds * 1000);
  }

  function markAutoEvent({ label, trigger, seconds } = {}) {
    if (mode !== 'auto' || !recording) {
      toast('Start the AutoClip watcher first', { type: 'info', detail: 'Open AutoClip and start the rolling buffer.' });
      return;
    }
    if (paused) {
      toast('AutoClip is paused', { type: 'info', detail: 'Resume the watcher before marking a highlight.' });
      return;
    }
    const custom = autoCustomInput?.value.trim() || '';
    const chosen = label || custom || autoLabelSelect?.value || 'Manual highlight';
    const kind = trigger || (chosen === 'Manual highlight' ? 'manual' : 'custom');
    if (autoPending) {
      if (autoPending.timer) clearTimeout(autoPending.timer);
      const pending = autoPending;
      autoPending = null;
      queueAutoSave(pending, { force: true });
    }
    const feedId = pushAutoFeed({ type: kind, label: chosen, confidence: 5 }, seconds ? 'Saving clip…' : 'Capturing 3s aftermath…');
    const pending = {
      trigger: kind,
      label: chosen,
      confidence: 5,
      thumb: captureAutoThumbnail(),
      thumbConfidence: 5,
      preSeconds: autoSettings.preRollSeconds,
      postSeconds: Math.min(3, autoSettings.postRollSeconds),
      events: [],
      feedId,
      manualSeconds: seconds || null,
      timer: null
    };
    if (autoCustomInput) autoCustomInput.value = '';
    if (seconds) {
      queueAutoSave(pending, { force: true });
      return;
    }
    autoPending = pending;
    updateAutoStatus();
    pending.timer = setTimeout(() => {
      if (autoPending === pending) autoPending = null;
      queueAutoSave(pending);
    }, pending.postSeconds * 1000);
  }

  function applyModeOptions() {
    const gif = mode === 'gif';
    const replay = mode === 'auto';
    fillSelect(
      fpsSelect,
      gif ? GIF_FPS_OPTIONS : replay ? [['30', '30 fps · AutoClip'], ['24', '24 fps · Cinematic']] : VIDEO_FPS_OPTIONS,
      gif ? '12' : replay ? '30' : '60'
    );
    fillSelect(qualitySelect, gif
      ? [['large', 'Large · 1080 px'], ['medium', 'Medium · 760 px'], ['small', 'Small · 480 px']]
      : replay
        ? [['auto', 'AutoClip · 720p · 4 Mbps'], ['small', 'Compact · 720p · 3.5 Mbps']]
        : [['high', 'High · 12 Mbps'], ['balanced', 'Balanced · 7 Mbps'], ['small', 'Compact · 3.5 Mbps']],
    gif ? 'medium' : replay ? 'auto' : 'high');
    qualityLabelEl.textContent = gif
      ? GIF_QUALITY_LABELS[qualitySelect.value]
      : replay ? AUTO_QUALITY_LABELS[qualitySelect.value] : VIDEO_QUALITY_LABELS[qualitySelect.value];
  }

  function updateMicStatus() {
    micToggle.classList.toggle('on', micPreferred);
    micToggle.setAttribute('aria-pressed', String(micPreferred));
    micStatus.textContent = micPreferred ? `On · ${micGain}%` : 'Off';
  }

  function updateSystemStatus() {
    systemToggle.classList.toggle('on', systemPreferred);
    systemToggle.setAttribute('aria-pressed', String(systemPreferred));
    systemStatus.textContent = systemPreferred ? `On · ${systemGain}%` : 'Off';
  }

  function updateAudioSummary() {
    const parts = [];
    if (micPreferred) parts.push('Mic');
    if (systemPreferred) parts.push('System');
    audioEl.textContent = mode === 'gif' ? 'Not used for GIF' : (parts.length ? parts.join(' + ') : 'No audio');
  }

  function updateEffectsSummary() {
    if (mode === 'gif') {
      effectsEl.textContent = webcamPreferred ? 'Webcam overlay' : 'Clean frame';
      return;
    }
    const parts = [];
    if (webcamPreferred) parts.push('Webcam');
    if (clickPreferred) parts.push('Clicks');
    if (keysPreferred) parts.push('Keys');
    effectsEl.textContent = parts.length ? parts.join(' · ') : 'Clean frame';
  }

  function updateNoiseUI() {
    noiseToggle.classList.toggle('on', noisePreferred);
    noiseToggle.setAttribute('aria-pressed', String(noisePreferred));
    noiseToggle.disabled = mode === 'gif' || recording;
    noiseToggle.classList.toggle('disabled', mode === 'gif' || recording);
  }

  function updateWebcamUI() {
    webcamToggle.classList.toggle('on', webcamPreferred);
    webcamToggle.setAttribute('aria-pressed', String(webcamPreferred));
    webcamOptions.hidden = !webcamPreferred;
    webcamSizeLabel.textContent = `${webcamSize}%`;
    webcamMirrorToggle.classList.toggle('on', webcamMirror);
    webcamMirrorToggle.setAttribute('aria-pressed', String(webcamMirror));
    webcamPreview.hidden = !webcamPreferred || recording;
    updateWebcamPreviewStyle();
    updateEffectsSummary();
  }

  function updateWebcamPreviewStyle() {
    if (!webcamPreview || !stage) return;
    const height = stage.clientHeight || 360;
    const size = Math.round(height * (webcamSize / 100));
    webcamPreview.style.width = `${size}px`;
    webcamPreview.style.height = `${size}px`;
    webcamPreview.className = `recorder-webcam-preview pos-${webcamPosition} shape-${webcamShape}${webcamMirror ? ' mirrored' : ''}`;
  }

  function setMode(next) {
    if (recording) return;
    mode = next;
    modal.modal.querySelectorAll('[data-recorder-mode] button').forEach((button) => button.classList.toggle('active', button.dataset.mode === mode));
    formatEl.textContent = mode === 'gif'
      ? 'Animated GIF'
      : mode === 'replay' ? 'WebM · VP9 · replay' : mode === 'auto' ? 'WebM · VP9 · AutoClip 720p' : 'WebM · VP9';
    applyModeOptions();
    updateMicStatus();
    updateSystemStatus();
    updateAudioSummary();
    updateNoiseUI();
    updateEffectsSummary();
    chaptersSection.hidden = mode === 'gif' || mode === 'replay' || mode === 'auto';
    clickToggle.disabled = mode === 'gif';
    keysToggle.disabled = mode === 'gif';
    clickToggle.classList.toggle('disabled', mode === 'gif');
    keysToggle.classList.toggle('disabled', mode === 'gif');
    startBtn.innerHTML = startButtonMarkup();
    const title = mode === 'gif'
      ? 'Record a GIF'
      : mode === 'replay' ? 'Instant replay' : mode === 'auto' ? 'AutoClip watcher' : 'Record your screen';
    const subtitle = mode === 'gif'
      ? 'Short, shareable clips with no cloud upload.'
      : mode === 'replay'
        ? 'Keep the last 30 seconds in memory and save a clip when something happens.'
        : mode === 'auto'
          ? 'A local rolling buffer that saves highlights when audio spikes or you mark a moment.'
          : 'Crisp, local-first recording. Nothing leaves your device.';
    modal.modal.querySelector('.modal-title').textContent = title;
    const subtitleEl = modal.modal.querySelector('.modal-sub');
    if (subtitleEl) subtitleEl.textContent = subtitle;
    placeholderCopy.textContent = mode === 'replay'
      ? 'Start the buffer, then save the last 10 or 30 seconds anytime.'
      : mode === 'auto'
        ? 'Start the watcher, then minimize SnapX and play. Highlights save automatically.'
        : mode === 'gif'
          ? 'Choose a display, then record a short GIF.'
          : 'Choose a display, then start recording.';
    resetClipPanel();
    if (autoPanel) autoPanel.hidden = mode !== 'auto';
    if (mode === 'auto') {
      syncAutoControls();
      renderAutoFeed();
      updateAutoStatus();
    }
  }

  function renderChapters() {
    chapterCount.textContent = String(chapters.length);
    chapterList.innerHTML = chapters.length
      ? chapters.map((chapter, index) => `
        <div class="recorder-chapter">
          <b>${formatChapterTime(chapter.t)}</b>
          <span>${escapeHtml(chapter.label)}</span>
          <button class="icon-btn sm" data-chapter-remove="${index}" type="button" aria-label="Remove chapter">${icon('x', 10)}</button>
        </div>
      `).join('')
      : '<span class="recorder-empty">No chapters yet</span>';
  }

  function addChapter() {
    if (!recording || mode !== 'video') return;
    const label = chapterName.value.trim() || `Chapter ${chapters.length + 1}`;
    chapters.push({ t: Math.round(activeElapsed()), label });
    chapterName.value = '';
    renderChapters();
    toast(`Chapter added · ${formatChapterTime(chapters[chapters.length - 1].t)}`, { type: 'info' });
  }

  function resetRecorderControls() {
    startBtn.hidden = Boolean(savedResult);
    startBtn.disabled = false;
    startBtn.innerHTML = startButtonMarkup();
    stopBtn.hidden = true;
    stopBtn.disabled = false;
    pauseBtn.hidden = true;
    pauseBtn.disabled = false;
    pauseBtn.innerHTML = mode === 'auto' ? `${icon('pause', 15)} Pause watcher` : `${icon('pause', 15)} Pause`;
    chapterQuickBtn.hidden = true;
    chapterQuickBtn.disabled = false;
    displaySelect.disabled = false;
    fpsSelect.disabled = false;
    qualitySelect.disabled = false;
    micToggle.disabled = false;
    systemToggle.disabled = false;
    noiseToggle.disabled = mode === 'gif';
    webcamToggle.disabled = false;
    clickToggle.disabled = mode === 'gif';
    keysToggle.disabled = mode === 'gif';
    cameraSelect.disabled = false;
    webcamPositionSelect.disabled = false;
    webcamShapeSelect.disabled = false;
    webcamSizeSlider.disabled = false;
    webcamMirrorToggle.disabled = false;
    chapterAddBtn.disabled = true;
    chapterName.disabled = false;
    modeSwitch.classList.remove('disabled');
    cancelBtn.hidden = false;
    webcamPreview.hidden = !webcamPreferred;
    autoBufferSelect.disabled = false;
    autoSensitivitySelect.disabled = false;
    autoBeforeSelect.disabled = false;
    autoAfterSelect.disabled = false;
    autoAudioToggle.disabled = false;
    autoLoudToggle.disabled = false;
    autoSaveToggle.disabled = false;
    autoLabelSelect.disabled = false;
    autoCustomInput.disabled = false;
    autoGameInput.disabled = false;
    autoMarkBtn.disabled = false;
    resetClipPanel();
    if (mode === 'auto') resetAutoPanel();
    if (autoPanel) autoPanel.hidden = mode !== 'auto';
    updateMicStatus();
    updateSystemStatus();
    updateAudioSummary();
    updateEffectsSummary();
    updateNoiseUI();
  }

  function lockRecorderControls() {
    displaySelect.disabled = true;
    fpsSelect.disabled = true;
    qualitySelect.disabled = true;
    micToggle.disabled = true;
    systemToggle.disabled = true;
    noiseToggle.disabled = true;
    webcamToggle.disabled = true;
    clickToggle.disabled = true;
    keysToggle.disabled = true;
    cameraSelect.disabled = true;
    webcamPositionSelect.disabled = true;
    webcamShapeSelect.disabled = true;
    webcamSizeSlider.disabled = true;
    webcamMirrorToggle.disabled = true;
    chapterName.disabled = false;
    chapterAddBtn.disabled = false;
    modeSwitch.classList.add('disabled');
    cancelBtn.hidden = true;
    clipsPanel.hidden = mode === 'gif' || mode === 'auto';
    if (autoPanel) autoPanel.hidden = mode !== 'auto';
    autoBufferSelect.disabled = true;
    autoSensitivitySelect.disabled = true;
    autoBeforeSelect.disabled = true;
    autoAfterSelect.disabled = true;
    autoAudioToggle.disabled = true;
    autoLoudToggle.disabled = true;
    autoSaveToggle.disabled = true;
    autoLabelSelect.disabled = false;
    autoCustomInput.disabled = false;
    autoGameInput.disabled = true;
    autoMarkBtn.disabled = false;
    stopBtn.innerHTML = mode === 'replay'
      ? `${icon('stop', 15)} Stop buffer`
      : mode === 'auto' ? `${icon('stop', 15)} Stop watcher` : `${icon('stop', 15)} Stop &amp; save`;
    pauseBtn.innerHTML = mode === 'replay'
      ? `${icon('pause', 15)} Pause buffer`
      : mode === 'auto' ? `${icon('pause', 15)} Pause watcher` : `${icon('pause', 15)} Pause`;
    lastClipSecond = -1;
    updateClipStatus();
    updateAutoStatus();
  }

  function updateQualityLabel() {
    qualityLabelEl.textContent = mode === 'gif'
      ? GIF_QUALITY_LABELS[qualitySelect.value]
      : mode === 'auto' ? AUTO_QUALITY_LABELS[qualitySelect.value] : VIDEO_QUALITY_LABELS[qualitySelect.value];
  }

  async function refreshCameras() {
    try {
      const devices = await navigator.mediaDevices.enumerateDevices();
      const cameras = devices.filter((device) => device.kind === 'videoinput');
      if (!cameras.length) {
        cameraSelect.innerHTML = '<option value="">Default camera</option>';
        return;
      }
      cameraSelect.innerHTML = cameras.map((camera, index) => `
        <option value="${escapeHtml(camera.deviceId)}" ${camera.deviceId === webcamDeviceId ? 'selected' : ''}>${escapeHtml(camera.label || `Camera ${index + 1}`)}</option>
      `).join('');
    } catch {
      cameraSelect.innerHTML = '<option value="">Default camera</option>';
    }
  }

  function stopWebcamStream() {
    if (webcamStream) {
      webcamStream.getTracks().forEach((track) => track.stop());
      webcamStream = null;
    }
    if (webcamVideo) webcamVideo.srcObject = null;
    if (webcamPreview) {
      webcamPreview.srcObject = null;
      webcamPreview.hidden = true;
    }
  }

  async function ensureWebcamStream() {
    if (webcamStream) return true;
    try {
      const videoConstraints = { width: { ideal: 1280 }, height: { ideal: 720 } };
      if (webcamDeviceId) videoConstraints.deviceId = { exact: webcamDeviceId };
      webcamStream = await navigator.mediaDevices.getUserMedia({ video: videoConstraints, audio: false });
      webcamVideo.srcObject = webcamStream;
      await webcamVideo.play().catch(() => {});
      webcamPreview.srcObject = webcamStream;
      await webcamPreview.play().catch(() => {});
      await refreshCameras();
      return true;
    } catch (error) {
      stopWebcamStream();
      toast('Camera unavailable', { type: 'error', detail: error.message || 'Check camera permission and try again.' });
      return false;
    }
  }

  async function setWebcamEnabled(next) {
    if (recording) return;
    webcamPreferred = next;
    localStorage.setItem('snapx.webcamEnabled', String(webcamPreferred));
    if (webcamPreferred) {
      const ok = await ensureWebcamStream();
      if (!ok) {
        webcamPreferred = false;
        localStorage.setItem('snapx.webcamEnabled', 'false');
      }
    } else {
      stopWebcamStream();
    }
    updateWebcamUI();
  }

  function cleanupStream() {
    if (gifTimer) clearInterval(gifTimer);
    gifTimer = null;
    if (timer) clearInterval(timer);
    timer = null;
    if (meterTimer) clearInterval(meterTimer);
    meterTimer = null;
    if (compositeTimer) clearTimeout(compositeTimer);
    compositeTimer = null;
    compositeActive = false;
    if (inputUnsubscribe) {
      inputUnsubscribe();
      inputUnsubscribe = null;
    }
    window.snapx.recordings.inputStop().catch(() => {});
    recordStream?.getAudioTracks().forEach((track) => track.stop());
    compositeStream?.getTracks().forEach((track) => track.stop());
    micStream?.getTracks().forEach((track) => track.stop());
    recordStream = null;
    compositeStream = null;
    micStream = null;
    stream?.getTracks().forEach((track) => track.stop());
    stream = null;
    if (audioContext) {
      audioContext.close().catch(() => {});
    }
    audioContext = null;
    audioDestination = null;
    micGainNode = null;
    systemGainNode = null;
    micAnalyser = null;
    systemAnalyser = null;
    micMeter.style.width = '0%';
    systemMeter.style.width = '0%';
    videoEl.srcObject = null;
    paused = false;
    pausedAt = 0;
    pausedTotal = 0;
    pausedEl.hidden = true;
    live.classList.remove('paused');
    if (webcamPreview) webcamPreview.hidden = !webcamPreferred;
    stopDiskMonitor();
    window.snapx.recordings.setAwake(false).catch(() => {});
  }

  const LOW_DISK_BYTES = 2 * 1024 * 1024 * 1024;
  const MIN_FREE_BYTES = 512 * 1024 * 1024;

  async function refreshDiskSpace() {
    const api = window.snapx.recordings;
    const space = typeof api.diskSpace === 'function' ? await api.diskSpace().catch(() => null) : null;
    if (!diskEl) return space;
    if (space) {
      diskEl.textContent = `${formatBytes(space.free)} free`;
      diskEl.classList.toggle('warn', space.free < LOW_DISK_BYTES);
    } else {
      diskEl.textContent = 'Unavailable';
    }
    return space;
  }

  async function checkDiskSpace() {
    if (!recording || mode !== 'video' || !diskSession) return;
    const space = await window.snapx.recordings.diskSpace().catch(() => null);
    if (!space) return;
    if (diskEl) {
      diskEl.textContent = `${formatBytes(space.free)} free`;
      diskEl.classList.toggle('warn', space.free < LOW_DISK_BYTES);
    }
    if (space.free < MIN_FREE_BYTES) {
      stopDiskMonitor();
      toast('Recording stopped — disk is nearly full', {
        type: 'error',
        detail: 'SnapX kept everything written so far. Free up space before recording again.'
      });
      stopRecording(true);
    } else if (!diskWarned && space.free < LOW_DISK_BYTES) {
      diskWarned = true;
      toast('Low disk space', {
        type: 'info',
        detail: `${formatBytes(space.free)} free. SnapX will stop safely before the drive fills.`
      });
    }
  }

  function startDiskMonitor() {
    stopDiskMonitor();
    diskWarned = false;
    if (!diskSession) return;
    refreshDiskSpace();
    diskMonitor = setInterval(checkDiskSpace, 30000);
  }

  function stopDiskMonitor() {
    if (diskMonitor) clearInterval(diskMonitor);
    diskMonitor = null;
  }

  function enqueueDiskChunk(blob) {
    if (!diskSession) return;
    const sessionId = diskSession.id;
    chunkChain = chunkChain.then(async () => {
      if (diskWriteError) return;
      const buffer = await blob.arrayBuffer();
      if (!buffer.byteLength) return;
      const result = await window.snapx.recordings.appendChunk(sessionId, buffer);
      if (diskSession?.id === sessionId && result?.bytes) diskSession.bytes = result.bytes;
    }).catch((error) => {
      if (!diskWriteError) {
        diskWriteError = error;
        toast('Recording could not reach the disk', {
          type: 'error',
          detail: error.message || 'Free up space, then try again.'
        });
      }
      if (recording && !finishing) stopRecording(true);
    });
    return chunkChain;
  }

  async function discardDiskSession() {
    stopDiskMonitor();
    const session = diskSession;
    diskSession = null;
    if (!session) return;
    await chunkChain.catch(() => {});
    await window.snapx.recordings.abortFile(session.id).catch(() => {});
  }

  function activeElapsed() {
    if (!recording && !finishing) return 0;
    const now = paused ? pausedAt : performance.now();
    return Math.max(0, now - startedAt - pausedTotal);
  }

  function startTimer() {
    startedAt = performance.now();
    pausedTotal = 0;
    timer = setInterval(() => {
      const elapsed = activeElapsed();
      timerEl.textContent = formatDuration(elapsed);
      updateClipStatus();
      updateAutoStatus();
      if (mode === 'gif' && elapsed > 15000) {
        stopRecording(true);
      }
    }, 100);
  }

  function captureGifFrame() {
    if (paused || !gifCanvas || !videoEl.videoWidth) return;
    const elapsed = activeElapsed();
    if (elapsed > 15000) return;
    if (compositeActive) drawCompositeFrame();
    const source = compositeActive ? compositeCanvas : videoEl;
    gifContext.drawImage(source, 0, 0, gifCanvas.width, gifCanvas.height);
    const frame = gifContext.getImageData(0, 0, gifCanvas.width, gifCanvas.height);
    gifFrames.push(frame);
  }

  function setPaused(next) {
    if (!recording) return;
    if (next === paused) return;
    if (next) {
      pausedAt = performance.now();
      paused = true;
      if (recorder?.state === 'recording') recorder.pause();
      pauseBtn.innerHTML = `${icon('play', 15)} Resume`;
      pausedEl.hidden = false;
      live.classList.add('paused');
      timerEl.textContent = formatDuration(activeElapsed());
    } else {
      pausedTotal += performance.now() - pausedAt;
      paused = false;
      if (recorder?.state === 'paused') recorder.resume();
      pauseBtn.innerHTML = `${icon('pause', 15)} Pause`;
      pausedEl.hidden = true;
      live.classList.remove('paused');
    }
  }

  function drawWebcamBubble() {
    const width = sourceWidth;
    const height = sourceHeight;
    const size = Math.round(Math.min(width, height) * (webcamSize / 100));
    const margin = Math.round(Math.min(width, height) * 0.035);
    let x = width - size - margin;
    let y = height - size - margin;
    if (webcamPosition === 'bl') x = margin;
    if (webcamPosition === 'tr') y = margin;
    if (webcamPosition === 'tl') {
      x = margin;
      y = margin;
    }
    const radius = webcamShape === 'circle' ? size / 2 : size * 0.18;
    const ctx = compositeContext;
    ctx.save();
    ctx.shadowColor = 'rgba(0,0,0,.45)';
    ctx.shadowBlur = Math.round(size * 0.14);
    ctx.shadowOffsetY = Math.round(size * 0.03);
    roundRectPath(ctx, x, y, size, size, radius);
    ctx.fillStyle = '#05080e';
    ctx.fill();
    ctx.restore();

    ctx.save();
    roundRectPath(ctx, x, y, size, size, radius);
    ctx.clip();
    const videoWidth = webcamVideo.videoWidth || 1;
    const videoHeight = webcamVideo.videoHeight || 1;
    const side = Math.min(videoWidth, videoHeight);
    const sourceX = (videoWidth - side) / 2;
    const sourceY = (videoHeight - side) / 2;
    if (webcamMirror) {
      ctx.translate(x + size, y);
      ctx.scale(-1, 1);
      ctx.drawImage(webcamVideo, sourceX, sourceY, side, side, 0, 0, size, size);
    } else {
      ctx.drawImage(webcamVideo, sourceX, sourceY, side, side, x, y, size, size);
    }
    ctx.restore();

    roundRectPath(ctx, x, y, size, size, radius);
    ctx.strokeStyle = 'rgba(255,255,255,.9)';
    ctx.lineWidth = Math.max(2, Math.round(size * 0.012));
    ctx.stroke();

    roundRectPath(ctx, x - 2, y - 2, size + 4, size + 4, radius + 2);
    ctx.strokeStyle = 'rgba(255,214,120,.5)';
    ctx.lineWidth = Math.max(1, Math.round(size * 0.006));
    ctx.stroke();
  }

  function drawClickBursts(now) {
    if (!clickBursts.length) return;
    clickBursts = clickBursts.filter((burst) => now - burst.start < 700);
    const ctx = compositeContext;
    const base = Math.min(sourceWidth, sourceHeight);
    for (const burst of clickBursts) {
      const progress = Math.max(0, Math.min(1, (now - burst.start) / 700));
      const radius = Math.max(4, base * 0.012) + progress * base * 0.045;
      const alpha = 1 - progress;
      const color = burst.button === 2 ? '120,190,255' : burst.button === 3 ? '190,150,255' : '255,214,120';
      ctx.save();
      ctx.strokeStyle = `rgba(${color},${alpha})`;
      ctx.lineWidth = Math.max(2, Math.round(base * 0.0025));
      ctx.beginPath();
      ctx.arc(burst.x, burst.y, radius, 0, Math.PI * 2);
      ctx.stroke();
      ctx.fillStyle = `rgba(${color},${alpha * 0.9})`;
      ctx.beginPath();
      ctx.arc(burst.x, burst.y, Math.max(3, base * 0.004), 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  }

  function drawKeystrokes(now) {
    if (!keystrokes.length) return;
    keystrokes = keystrokes.filter((entry) => now - entry.start < 2800);
    if (!keystrokes.length) return;
    const ctx = compositeContext;
    const font = Math.max(13, Math.round(sourceHeight * 0.017));
    const padX = Math.round(font * 0.7);
    const gap = Math.round(font * 0.35);
    const keyHeight = Math.round(font * 1.9);
    const padY = Math.round(padX * 0.6);
    ctx.save();
    ctx.font = `600 ${font}px "Segoe UI", system-ui, sans-serif`;
    const widths = keystrokes.map((entry) => ctx.measureText(entry.label).width + padX * 2);
    const totalWidth = widths.reduce((sum, value) => sum + value, 0) + gap * (keystrokes.length - 1) + padX * 2;
    const x = (sourceWidth - totalWidth) / 2;
    const y = sourceHeight - keyHeight - padY * 2 - Math.round(sourceHeight * 0.055);
    const pillHeight = keyHeight + padY * 2;
    roundRectPath(ctx, x, y, totalWidth, pillHeight, pillHeight / 2);
    ctx.fillStyle = 'rgba(5,8,14,.78)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,.16)';
    ctx.lineWidth = 1.5;
    ctx.stroke();
    let cursorX = x + padX;
    keystrokes.forEach((entry, index) => {
      const keyWidth = widths[index];
      const keyY = y + padY;
      roundRectPath(ctx, cursorX, keyY, keyWidth, keyHeight, Math.min(8, keyHeight * 0.25));
      ctx.fillStyle = 'rgba(255,255,255,.12)';
      ctx.fill();
      ctx.strokeStyle = 'rgba(255,255,255,.18)';
      ctx.stroke();
      ctx.fillStyle = '#fff';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(entry.label, cursorX + keyWidth / 2, keyY + keyHeight / 2 + 1);
      cursorX += keyWidth + gap;
    });
    ctx.restore();
  }

  function drawCompositeFrame() {
    if (!compositeContext || !sourceWidth || !sourceHeight) return;
    if (videoEl.readyState < 2) return;
    compositeContext.drawImage(videoEl, 0, 0, sourceWidth, sourceHeight);
    if (webcamPreferred && webcamVideo?.readyState >= 2) drawWebcamBubble();
    const now = performance.now();
    drawClickBursts(now);
    drawKeystrokes(now);
  }

  function startCompositePipeline(fps) {
    compositeCanvas = document.createElement('canvas');
    compositeCanvas.width = sourceWidth;
    compositeCanvas.height = sourceHeight;
    compositeContext = compositeCanvas.getContext('2d');
    compositeStream = compositeCanvas.captureStream(fps);
    compositeActive = true;
    if (mode !== 'gif') {
      const tick = () => {
        if (!compositeActive) return;
        drawCompositeFrame();
        if (typeof videoEl.requestVideoFrameCallback === 'function') {
          videoEl.requestVideoFrameCallback(tick);
        } else {
          compositeTimer = setTimeout(tick, Math.max(8, Math.round(1000 / fps)));
        }
      };
      if (typeof videoEl.requestVideoFrameCallback === 'function') {
        videoEl.requestVideoFrameCallback(tick);
      } else {
        compositeTimer = setTimeout(tick, 0);
      }
    }
  }

  async function setupAudioGraph() {
    const micTrack = micStream?.getAudioTracks()[0];
    const systemTrack = stream?.getAudioTracks()[0];
    if (!micTrack && !systemTrack) return [];
    try {
      audioContext = new AudioContext({ sampleRate: 48000 });
      if (audioContext.state === 'suspended') await audioContext.resume();
      audioDestination = audioContext.createMediaStreamDestination();
      if (micTrack) {
        const source = audioContext.createMediaStreamSource(new MediaStream([micTrack]));
        micGainNode = audioContext.createGain();
        micGainNode.gain.value = micGain / 100;
        micAnalyser = audioContext.createAnalyser();
        micAnalyser.fftSize = 256;
        source.connect(micGainNode).connect(audioDestination);
        source.connect(micAnalyser);
      }
      if (systemTrack) {
        const source = audioContext.createMediaStreamSource(new MediaStream([systemTrack]));
        systemGainNode = audioContext.createGain();
        systemGainNode.gain.value = systemGain / 100;
        systemAnalyser = audioContext.createAnalyser();
        systemAnalyser.fftSize = 256;
        source.connect(systemGainNode).connect(audioDestination);
        source.connect(systemAnalyser);
      }
      return audioDestination.stream.getAudioTracks();
    } catch (error) {
      toast('Audio mixer unavailable', { type: 'error', detail: error.message });
      return [];
    }
  }

  function readMeter(analyser) {
    if (!analyser) return 0;
    const data = new Uint8Array(analyser.fftSize);
    analyser.getByteTimeDomainData(data);
    let sum = 0;
    for (const value of data) {
      const normalized = (value - 128) / 128;
      sum += normalized * normalized;
    }
    return Math.min(1, Math.sqrt(sum / data.length) * 4);
  }

  function startMeters() {
    if (meterTimer) clearInterval(meterTimer);
    meterTimer = setInterval(() => {
      const micLevel = readMeter(micAnalyser);
      const systemLevel = readMeter(systemAnalyser);
      micMeter.style.width = `${Math.round(micLevel * 100)}%`;
      systemMeter.style.width = `${Math.round(systemLevel * 100)}%`;
      if (mode === 'auto' && recording && !paused) {
        const now = performance.now();
        if (autoSettings.detectLoud && autoMicDetector && micAnalyser) {
          const event = autoMicDetector.push(micLevel, now);
          if (event) handleAutoDetected(event);
        }
        if (autoSettings.detectAudio && autoSystemDetector && systemAnalyser) {
          const event = autoSystemDetector.push(systemLevel, now);
          if (event) handleAutoDetected(event);
        }
      }
    }, 90);
  }

  function handleInputEvent(event) {
    if (!recording || paused || mode === 'gif' || !displayInfo?.bounds?.width || !displayInfo?.bounds?.height) return;
    if (event.type === 'click' && clickPreferred) {
      const scaleX = sourceWidth / displayInfo.bounds.width;
      const scaleY = sourceHeight / displayInfo.bounds.height;
      const x = (event.x - displayInfo.bounds.x) * scaleX;
      const y = (event.y - displayInfo.bounds.y) * scaleY;
      if (x >= 0 && x <= sourceWidth && y >= 0 && y <= sourceHeight) {
        clickBursts.push({ x, y, start: performance.now(), button: event.button });
      }
    } else if (event.type === 'key' && keysPreferred) {
      keystrokes.push({ label: String(event.label || '').slice(0, 24), start: performance.now() });
      if (keystrokes.length > 8) keystrokes.shift();
    }
  }

  async function startInputCapture() {
    if (!clickPreferred && !keysPreferred) return;
    try {
      inputUnsubscribe = window.snapx.recordings.onInput(handleInputEvent);
      const result = await window.snapx.recordings.inputStart();
      if (result?.ok) return;
      throw new Error(result?.reason || 'failed');
    } catch (error) {
      inputUnsubscribe?.();
      inputUnsubscribe = null;
      clickPreferred = false;
      keysPreferred = false;
      localStorage.setItem('snapx.clickEffects', 'false');
      localStorage.setItem('snapx.keystrokeDisplay', 'false');
      clickToggle.classList.remove('on');
      keysToggle.classList.remove('on');
      clickToggle.setAttribute('aria-pressed', 'false');
      keysToggle.setAttribute('aria-pressed', 'false');
      updateEffectsSummary();
      const reason = error?.message;
      const detail = reason === 'accessibility'
        ? 'Allow SnapX in System Settings → Privacy & Security → Accessibility, then try again.'
        : reason === 'unavailable'
          ? 'Global input capture is not available in this build.'
          : 'Could not start global input capture.';
      toast('Input effects unavailable', { type: 'error', detail });
    }
  }

  async function startRecording() {
    if (recording) return;
    savedResult = null;
    chapters = [];
    clickBursts = [];
    keystrokes = [];
    renderChapters();
    const displayId = displaySelect.value;
    const quality = qualitySelect.value;
    const fps = mode === 'gif'
      ? Math.max(5, Math.min(15, Number(fpsSelect.value) || 12))
      : mode === 'auto'
        ? Math.max(10, Math.min(30, Number(fpsSelect.value) || 30))
        : Math.max(10, Math.min(120, Number(fpsSelect.value) || 60));
    const wantsSystemAudio = mode !== 'gif' && systemPreferred;
    const captureVideo = { frameRate: { ideal: fps, max: fps } };
    if (mode === 'auto') {
      // Native 1080p high-motion gameplay can starve the VP9 encoder and bake
      // frame gaps into saved highlights, so give AutoClip a 720p motion budget.
      captureVideo.width = { max: 1280 };
      captureVideo.height = { max: 720 };
    }
    try {
      await window.snapx.recordings.setSource(Number(displayId));
      displayInfo = await window.snapx.recordings.displayInfo().catch(() => null);
      try {
        stream = await navigator.mediaDevices.getDisplayMedia({
          video: captureVideo,
          audio: wantsSystemAudio
        });
      } catch (error) {
        if (!wantsSystemAudio) throw error;
        toast('System audio is unavailable for this display', { type: 'info', detail: 'Recording continues without system audio.' });
        stream = await navigator.mediaDevices.getDisplayMedia({
          video: captureVideo,
          audio: false
        });
      }
      const captureTrack = stream.getVideoTracks()[0];
      if (mode === 'auto' && captureTrack && 'contentHint' in captureTrack) {
        captureTrack.contentHint = 'motion';
      }
      videoEl.srcObject = stream;
      await videoEl.play().catch(() => {});
      const settings = stream.getVideoTracks()[0]?.getSettings() || {};
      sourceWidth = settings.width || videoEl.videoWidth || 1920;
      sourceHeight = settings.height || videoEl.videoHeight || 1080;
      resEl.textContent = `${sourceWidth} × ${sourceHeight}`;
      placeholder.hidden = true;
      live.hidden = false;
      paused = false;
      pausedTotal = 0;
      recording = true;
      finishing = false;
      chunks = [];
      diskSession = null;
      chunkChain = Promise.resolve();
      diskWriteError = null;
      diskWarned = false;
      gifFrames = [];
      recordingTitle = `Screen recording · ${new Date().toLocaleDateString()}`;
      if (mode !== 'gif') {
        const autoMode = mode === 'auto';
        clipBuffer = new WebmClipBuffer({
          maxSeconds: autoMode ? autoSettings.bufferSeconds : 30,
          maxBytes: autoMode
            ? Math.max(80_000_000, autoSettings.bufferSeconds * 1_200_000 + 40_000_000)
            : 320_000_000
        });
        window.snapx.recordings.setClipActive(true).catch(() => {});
        window.snapx.recordings.setAutoActive(autoMode).catch(() => {});
      } else {
        window.snapx.recordings.setClipActive(false).catch(() => {});
        window.snapx.recordings.setAutoActive(false).catch(() => {});
      }

      if (mode !== 'gif') {
        if (micPreferred) {
          try {
            micStream = await navigator.mediaDevices.getUserMedia({
              audio: {
                echoCancellation: true,
                noiseSuppression: noisePreferred,
                autoGainControl: true
              }
            });
          } catch {
            micStream = null;
            toast('Microphone unavailable', { type: 'info', detail: 'Recording continues without microphone audio.' });
          }
        }
        if (webcamPreferred) {
          const cameraReady = await ensureWebcamStream();
          if (!cameraReady) {
            webcamPreferred = false;
            localStorage.setItem('snapx.webcamEnabled', 'false');
            updateWebcamUI();
          }
        }
        const audioTracks = await setupAudioGraph();
        if (wantsSystemAudio && !stream.getAudioTracks().length) {
          toast('System audio was not captured', { type: 'info', detail: 'This display or operating system did not provide a loopback track.' });
        }
        const needsComposite = webcamPreferred || clickPreferred || keysPreferred;
        let videoTrack = stream.getVideoTracks()[0];
        if (needsComposite) {
          startCompositePipeline(fps);
          videoTrack = compositeStream.getVideoTracks()[0];
        }
        recordStream = new MediaStream([videoTrack, ...audioTracks]);
        const qualityBitrate = VIDEO_BITRATES[quality] || VIDEO_BITRATES.high;
        const bitrate = mode === 'auto'
          ? Math.min(4_000_000, qualityBitrate)
          : Math.min(24_000_000, Math.round(qualityBitrate * (fps >= 120 ? 1.6 : 1)));
        if (mode === 'video') {
          const space = await refreshDiskSpace();
          if (space && space.free < MIN_FREE_BYTES) {
            throw new Error(`Not enough free disk space (${formatBytes(space.free)} available). Free up at least 512 MB and try again.`);
          }
          try {
            diskSession = await window.snapx.recordings.startFile({
              title: recordingTitle,
              prefix: 'snapx',
              extension: 'webm'
            });
          } catch (error) {
            diskSession = null;
            toast('Streaming to disk unavailable', {
              type: 'info',
              detail: 'This recording will stay in memory, which may limit very long captures.'
            });
            console.warn('SnapX disk streaming unavailable:', error);
          }
        }
        recorder = new MediaRecorder(recordStream, {
          mimeType: supportedMime(audioTracks.length > 0),
          videoBitsPerSecond: bitrate
        });
        recorder.ondataavailable = (event) => {
          const data = event.data;
          if (!data?.size) return;
          if (mode === 'video' && diskSession) enqueueDiskChunk(data);
          else if (mode !== 'replay' && mode !== 'auto') chunks.push(data);
          if (clipBuffer) clipBuffer.push(data).catch(() => {});
        };
        recorder.start(250);
        if (mode === 'video') {
          window.snapx.recordings.setAwake(true).catch(() => {});
          startDiskMonitor();
        }
        const audioParts = [];
        if (micStream) audioParts.push('mic');
        if (stream.getAudioTracks().length) audioParts.push('system');
        formatEl.textContent = `WebM · VP9${audioParts.length ? ' + audio' : ''}${mode === 'replay' ? ' · replay' : mode === 'auto' ? ' · AutoClip 720p' : ''}`;
        audioEl.textContent = audioParts.length ? audioParts.map((part) => part === 'mic' ? 'Microphone' : 'System').join(' + ') : 'No audio';
        if (mode === 'auto') {
          autoSystemDetector = new AudioEventDetector({ sensitivity: autoSettings.sensitivity, kind: 'audio', cooldownMs: 7000 });
          autoMicDetector = new AudioEventDetector({ sensitivity: autoSettings.sensitivity, kind: 'loud', cooldownMs: 9000 });
          autoFeedItems = [];
          renderAutoFeed();
          updateAutoStatus();
        }
        startMeters();
        if (clickPreferred || keysPreferred) await startInputCapture();
      } else {
        const maxWidth = GIF_WIDTHS[quality] || GIF_WIDTHS.medium;
        const ratio = Math.min(1, maxWidth / Math.max(1, sourceWidth));
        gifCanvas = document.createElement('canvas');
        gifCanvas.width = Math.max(2, Math.round(sourceWidth * ratio));
        gifCanvas.height = Math.max(2, Math.round(sourceHeight * ratio));
        gifContext = gifCanvas.getContext('2d', { willReadFrequently: true });
        frameDelay = Math.round(1000 / Math.min(15, Math.max(5, fps)));
        if (webcamPreferred) {
          const cameraReady = await ensureWebcamStream();
          if (!cameraReady) {
            webcamPreferred = false;
            localStorage.setItem('snapx.webcamEnabled', 'false');
            updateWebcamUI();
          } else {
            startCompositePipeline(fps);
          }
        }
        gifTimer = setInterval(captureGifFrame, frameDelay);
        formatEl.textContent = `GIF · ${gifCanvas.width} × ${gifCanvas.height}`;
      }

      webcamPreview.hidden = true;
      startBtn.hidden = true;
      stopBtn.hidden = false;
      pauseBtn.hidden = false;
      chapterQuickBtn.hidden = mode === 'gif' || mode === 'replay' || mode === 'auto';
      lockRecorderControls();
      startTimer();
      if (mode === 'replay') {
        toast('Instant replay is buffering', { type: 'success', detail: 'Minimize SnapX and use the clip shortcuts whenever something happens.' });
      } else if (mode === 'auto') {
        toast('AutoClip is watching', {
          type: 'success',
          detail: 'Keep SnapX minimized. Highlights save automatically, or mark one with the AutoClip shortcut.'
        });
      } else {
        toast(mode === 'gif' ? 'GIF recording started' : 'Screen recording started', { type: 'info' });
      }
    } catch (error) {
      await discardDiskSession();
      recording = false;
      finishing = false;
      window.snapx.recordings.setClipActive(false).catch(() => {});
      window.snapx.recordings.setAutoActive(false).catch(() => {});
      clipBuffer = null;
      cleanupStream();
      resetRecorderControls();
      toast(error.message || 'Could not start recording', { type: 'error', detail: 'Screen recording permission may be required.' });
    }
  }

  async function stopRecording(save = true) {
    if (!recording || finishing) return;
    finishing = true;
    if (mode === 'auto' && autoPending) {
      if (autoPending.timer) clearTimeout(autoPending.timer);
      const pending = autoPending;
      autoPending = null;
      await queueAutoSave(pending, { force: true });
    }
    if (mode === 'auto') await autoSaveChain.catch(() => {});
    recording = false;
    const elapsed = paused ? pausedAt - startedAt - pausedTotal : performance.now() - startedAt - pausedTotal;
    if (timer) clearInterval(timer);
    timer = null;
    if (gifTimer) clearInterval(gifTimer);
    gifTimer = null;
    if (meterTimer) clearInterval(meterTimer);
    meterTimer = null;
    compositeActive = false;
    if (inputUnsubscribe) {
      inputUnsubscribe();
      inputUnsubscribe = null;
    }
    window.snapx.recordings.inputStop().catch(() => {});

    try {
      if (mode === 'gif') {
        if (!save) {
          toast('GIF recording discarded');
          return;
        }
        if (gifFrames.length < 2) {
          toast('GIF was too short', { type: 'error' });
          return;
        }
        stopBtn.disabled = true;
        pauseBtn.disabled = true;
        stopBtn.innerHTML = `<span class="spinner"></span> Encoding GIF…`;
        await new Promise((resolve) => setTimeout(resolve, 50));
        const maxColors = GIF_COLORS[qualitySelect.value] || 128;
        const encoder = new GIFEncoder();
        for (let i = 0; i < gifFrames.length; i += 1) {
          const frame = gifFrames[i];
          const palette = quantize(frame.data, maxColors, { format: 'rgb565' });
          const index = applyPalette(frame.data, palette, 'rgb565');
          encoder.writeFrame(index, frame.width, frame.height, {
            palette,
            delay: frameDelay,
            repeat: 0,
            dispose: 1
          });
          if (i % 6 === 0) {
            stopBtn.innerHTML = `<span class="spinner"></span> Encoding ${Math.round(((i + 1) / gifFrames.length) * 100)}%`;
            await new Promise((resolve) => setTimeout(resolve, 0));
          }
        }
        encoder.finish();
        const blob = new Blob([encoder.bytes()], { type: 'image/gif' });
        const dataUrl = await blobToDataUrl(blob);
        const response = await window.snapx.recordings.save({
          dataUrl,
          extension: 'gif',
          title: `GIF · ${new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`,
          chapters: [],
          duration: Math.round(elapsed)
        });
        savedResult = response;
        await ctx.refreshGallery?.();
        showSavedResult(modal, response, dataUrl, elapsed, 'GIF');
        toast('GIF saved to library', { type: 'success', detail: formatBytes(blob.size) });
      } else if (mode === 'replay') {
        await new Promise((resolve) => {
          if (!recorder || recorder.state === 'inactive') {
            resolve();
            return;
          }
          recorder.onstop = resolve;
          recorder.stop();
        });
        toast('Replay buffer stopped', { type: 'info', detail: 'No full recording was saved. Any clips you captured are in Videos.' });
      } else if (mode === 'auto') {
        await new Promise((resolve) => {
          if (!recorder || recorder.state === 'inactive') {
            resolve();
            return;
          }
          recorder.onstop = resolve;
          recorder.stop();
        });
        toast('AutoClip watcher stopped', { type: 'info', detail: 'Saved highlights are in the AutoClip library.' });
      } else {
        await new Promise((resolve) => {
          if (!recorder || recorder.state === 'inactive') {
            resolve();
            return;
          }
          recorder.onstop = resolve;
          recorder.stop();
        });
        if (!save) {
          await discardDiskSession();
          toast('Recording discarded');
          return;
        }
        stopBtn.disabled = true;
        pauseBtn.disabled = true;
        stopBtn.innerHTML = `<span class="spinner"></span> Saving recording…`;
        const safeChapters = chapters.map((chapter) => ({ t: chapter.t, label: chapter.label }));
        if (diskSession) {
          await chunkChain.catch(() => {});
          const session = diskSession;
          diskSession = null;
          stopDiskMonitor();
          const response = await window.snapx.recordings.finishFile(session.id, {
            title: recordingTitle,
            chapters: safeChapters,
            duration: Math.round(elapsed)
          });
          savedResult = response;
          const previewUrl = response.fileName
            ? `snapx://autoclip/${encodeURIComponent(response.fileName)}`
            : '';
          showSavedResult(modal, response, '', elapsed, 'video', response.bytes || 0, previewUrl);
          toast(response.partial ? 'Recording saved with warnings' : 'Recording saved', {
            type: response.partial ? 'info' : 'success',
            detail: response.partial
              ? `Saved ${formatBytes(response.bytes || 0)} before the disk error. ${response.filePath || ''}`
              : response.filePath || ''
          });
        } else {
          const blob = new Blob(chunks, { type: recorder?.mimeType || 'video/webm' });
          if (!blob.size) throw new Error('The recording was empty.');
          const dataUrl = await blobToDataUrl(blob);
          const response = await window.snapx.recordings.save({
            dataUrl,
            extension: 'webm',
            title: recordingTitle,
            chapters: safeChapters,
            duration: Math.round(elapsed)
          });
          savedResult = response;
          showSavedResult(modal, response, dataUrl, elapsed, 'video', blob.size);
          toast('Recording saved', { type: 'success', detail: response.filePath || '' });
        }
      }
    } catch (error) {
      toast(error.message || 'Could not save recording', { type: 'error' });
      stopBtn.disabled = false;
      pauseBtn.disabled = false;
      stopBtn.innerHTML = `${icon('stop', 15)} Stop & save`;
    } finally {
      if (diskSession) await discardDiskSession();
      finishing = false;
      clipBuffer = null;
      clipSaving = false;
      autoPending = null;
      autoSaving = false;
      autoSystemDetector = null;
      autoMicDetector = null;
      window.snapx.recordings.setClipActive(false).catch(() => {});
      window.snapx.recordings.setAutoActive(false).catch(() => {});
      cleanupStream();
      live.hidden = true;
      resetRecorderControls();
      if (!savedResult) {
        placeholder.hidden = false;
      } else {
        cancelBtn.hidden = true;
      }
    }
  }

  async function saveClip(seconds) {
    if (mode === 'gif' || !recording || !clipBuffer) {
      toast('Start a recording or replay buffer first', { type: 'info', detail: 'Clips are available while Video or Replay is recording.' });
      return;
    }
    if (clipSaving) return;
    clipSaving = true;
    clipButtons.forEach((button) => { button.disabled = true; });
    setClipStatus(`Saving ${seconds}s…`, 'gold');
    try {
      const result = await clipBuffer.build(seconds);
      if (!result.bytes?.length || result.durationMs < 400) {
        throw new Error('Wait a moment for the video buffer to fill.');
      }
      const actualSeconds = Math.max(1, Math.round(result.durationMs / 1000));
      const response = await window.snapx.recordings.saveClip({
        bytes: result.bytes,
        extension: 'webm',
        title: `Clip · ${actualSeconds}s · ${new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`,
        duration: Math.round(result.durationMs)
      });
      const short = actualSeconds < seconds - 1;
      toast(short ? 'Clip saved · buffer was still filling' : 'Clip saved', {
        type: 'success',
        detail: `${actualSeconds}s · ${formatBytes(result.bytes.length)} · ${response.filePath || 'Videos folder'}`
      });
    } catch (error) {
      toast('Could not save clip', { type: 'error', detail: error.message });
    } finally {
      clipSaving = false;
      clipButtons.forEach((button) => { button.disabled = false; });
      lastClipSecond = -1;
      updateClipStatus();
    }
  }

  function showSavedResult(modalEntry, response, dataUrl, elapsed, kind, bytes = 0, localUrl = '') {
    const isGif = kind === 'GIF';
    const previewSrc = dataUrl || localUrl;
    const body = modalEntry.modal.querySelector('.modal-body');
    modalEntry.modal.querySelector('.modal-title').textContent = isGif ? 'GIF ready' : 'Recording saved';
    modalEntry.modal.querySelector('.modal-sub').textContent = `${formatDurationShort(elapsed)} · ${isGif ? 'Animated GIF' : 'WebM video'}${bytes ? ` · ${formatBytes(bytes)}` : ''}`;
    const savedChapters = Array.isArray(response?.chapters) ? response.chapters : chapters;
    body.innerHTML = `
      <div class="recording-result">
        <div class="recording-result-preview">
          ${previewSrc ? (isGif ? `<img src="${previewSrc}" alt="GIF recording">` : `<video src="${previewSrc}" autoplay loop muted playsinline></video>`) : `<div class="video-file-icon">${icon('video', 30)}<span>WEBM</span></div>`}
          <span class="recording-result-badge">${icon(isGif ? 'gif' : 'video', 12)} ${isGif ? 'GIF' : 'Video'}</span>
        </div>
        <div class="recording-result-copy">
          <h3>${isGif ? 'Your GIF is ready to share' : 'Your recording is safe'}</h3>
          <p>${isGif ? 'The GIF was added to your SnapX library. Open it in the editor, copy it, or share it anywhere.' : 'SnapX streamed the WebM file straight to your Videos folder. No cloud upload, no waiting.'}</p>
          <div class="recording-result-meta">
            <span><b>Duration</b>${formatDurationShort(elapsed)}</span>
            <span><b>Storage</b>${isGif ? 'Library' : 'Videos folder'}</span>
            <span><b>Privacy</b>Local only</span>
            ${savedChapters.length ? `<span><b>Chapters</b>${savedChapters.length}</span>` : ''}
          </div>
          ${savedChapters.length ? `
            <div class="recording-result-chapters">
              <div class="recording-result-chapters-head"><b>${icon('bookmark', 12)} Chapters</b><button class="btn btn-ghost btn-sm" data-recorder-copy-chapters type="button">${icon('copy', 11)} Copy list</button></div>
              <div class="recording-result-chapter-list">
                ${savedChapters.map((chapter) => `<span><b>${formatChapterTime(chapter.t)}</b>${escapeHtml(chapter.label)}</span>`).join('')}
              </div>
              ${response?.chaptersPath ? `<small class="recording-result-hint">${icon('file', 10)} Saved next to the video as .chapters.json</small>` : ''}
            </div>
          ` : ''}
        </div>
      </div>
      <div class="modal-inline-actions">
        ${isGif ? `<button class="btn btn-primary" data-recorder-copy type="button">${icon('copy', 14)} Copy GIF</button>` : ''}
        <button class="btn btn-secondary" data-recorder-reveal type="button">${icon('folderOpen', 14)} ${isGif ? 'Show in library' : 'Show file'}</button>
        ${dataUrl ? `<button class="btn btn-secondary" data-recorder-download type="button">${icon('download', 14)} Download</button>` : ''}
        <button class="btn btn-ghost" data-recorder-done type="button">Done</button>
      </div>
    `;
    modalEntry.modal.querySelector('.recorder-actions')?.remove();
    modalEntry.modal.querySelector('.recorder-note')?.remove();
    modalEntry.modal.querySelector('.recorder-side')?.remove();
    modalEntry.modal.querySelector('.recorder-stage')?.remove();
    body.classList.add('recording-done');
    body.querySelector('[data-recorder-done]')?.addEventListener('click', () => modalEntry.close());
    body.querySelector('[data-recorder-reveal]')?.addEventListener('click', async () => {
      if (isGif) {
        modalEntry.close();
        ctx.navigate('gallery', { highlight: response.item?.id });
      } else if (response.filePath) {
        await window.snapx.app.showItemInFolder(response.filePath);
      }
    });
    body.querySelector('[data-recorder-copy-chapters]')?.addEventListener('click', async () => {
      const text = savedChapters.map((chapter) => `${formatChapterTime(chapter.t)} ${chapter.label}`).join('\n');
      await window.snapx.clipboard.text(text);
      toast('Chapter list copied', { type: 'success' });
    });
    if (isGif && dataUrl) {
      body.querySelector('[data-recorder-copy]')?.addEventListener('click', async () => {
        try {
          await window.snapx.clipboard.image(dataUrl);
          toast('GIF copied to clipboard', { type: 'success' });
        } catch {
          toast('Clipboard does not support animated GIFs', { type: 'error' });
        }
      });
    }
    if (dataUrl) {
      body.querySelector('[data-recorder-download]')?.addEventListener('click', () => {
        downloadDataUrl(dataUrl, isGif ? 'snapx-recording.gif' : 'snapx-recording.webm');
      });
    }
  }

  setMode(mode);
  refreshDiskSpace();
  updateMicStatus();
  updateSystemStatus();
  updateAudioSummary();
  updateEffectsSummary();
  updateNoiseUI();
  updateWebcamUI();
  refreshCameras();
  if (webcamPreferred) ensureWebcamStream();
  updateWebcamPreviewStyle();
  setTimeout(updateWebcamPreviewStyle, 80);
  window.addEventListener('resize', updateWebcamPreviewStyle);

  modeSwitch.addEventListener('click', (event) => {
    const button = event.target.closest('[data-mode]');
    if (button) setMode(button.dataset.mode);
  });

  qualitySelect.addEventListener('change', updateQualityLabel);

  autoBufferSelect.addEventListener('change', () => commitAutoSettings({ bufferSeconds: Number(autoBufferSelect.value) }));
  autoSensitivitySelect.addEventListener('change', () => commitAutoSettings({ sensitivity: autoSensitivitySelect.value }));
  autoBeforeSelect.addEventListener('change', () => commitAutoSettings({ preRollSeconds: Number(autoBeforeSelect.value) }));
  autoAfterSelect.addEventListener('change', () => commitAutoSettings({ postRollSeconds: Number(autoAfterSelect.value) }));
  autoAudioToggle.addEventListener('click', () => commitAutoSettings({ detectAudio: !autoSettings.detectAudio }));
  autoLoudToggle.addEventListener('click', () => commitAutoSettings({ detectLoud: !autoSettings.detectLoud }));
  autoSaveToggle.addEventListener('click', () => commitAutoSettings({ autoSave: !autoSettings.autoSave }));
  autoGameInput.addEventListener('change', () => commitAutoSettings({ game: autoGameInput.value }));
  autoMarkBtn.addEventListener('click', () => markAutoEvent());

  micToggle.addEventListener('click', () => {
    if (recording) return;
    micPreferred = !micPreferred;
    localStorage.setItem('snapx.micEnabled', String(micPreferred));
    updateMicStatus();
    updateAudioSummary();
  });

  systemToggle.addEventListener('click', () => {
    if (recording) return;
    systemPreferred = !systemPreferred;
    localStorage.setItem('snapx.systemAudioEnabled', String(systemPreferred));
    updateSystemStatus();
    updateAudioSummary();
  });

  noiseToggle.addEventListener('click', () => {
    if (recording) return;
    noisePreferred = !noisePreferred;
    localStorage.setItem('snapx.noiseSuppression', String(noisePreferred));
    updateNoiseUI();
  });

  webcamToggle.addEventListener('click', () => {
    if (recording) return;
    setWebcamEnabled(!webcamPreferred);
  });

  cameraSelect.addEventListener('change', async () => {
    if (recording) return;
    webcamDeviceId = cameraSelect.value;
    localStorage.setItem('snapx.webcamDevice', webcamDeviceId);
    if (webcamStream) {
      stopWebcamStream();
      await ensureWebcamStream();
      updateWebcamUI();
    }
  });

  webcamPositionSelect.addEventListener('change', () => {
    if (recording) return;
    webcamPosition = webcamPositionSelect.value;
    localStorage.setItem('snapx.webcamPosition', webcamPosition);
    updateWebcamPreviewStyle();
  });

  webcamShapeSelect.addEventListener('change', () => {
    if (recording) return;
    webcamShape = webcamShapeSelect.value;
    localStorage.setItem('snapx.webcamShape', webcamShape);
    updateWebcamPreviewStyle();
  });

  webcamSizeSlider.addEventListener('input', () => {
    if (recording) return;
    webcamSize = Number(webcamSizeSlider.value) || 22;
    localStorage.setItem('snapx.webcamSize', String(webcamSize));
    updateWebcamUI();
  });

  webcamMirrorToggle.addEventListener('click', () => {
    if (recording) return;
    webcamMirror = !webcamMirror;
    localStorage.setItem('snapx.webcamMirror', String(webcamMirror));
    updateWebcamUI();
  });

  clickToggle.addEventListener('click', () => {
    if (recording || mode === 'gif') return;
    clickPreferred = !clickPreferred;
    localStorage.setItem('snapx.clickEffects', String(clickPreferred));
    clickToggle.classList.toggle('on', clickPreferred);
    clickToggle.setAttribute('aria-pressed', String(clickPreferred));
    updateEffectsSummary();
  });

  keysToggle.addEventListener('click', () => {
    if (recording || mode === 'gif') return;
    keysPreferred = !keysPreferred;
    localStorage.setItem('snapx.keystrokeDisplay', String(keysPreferred));
    keysToggle.classList.toggle('on', keysPreferred);
    keysToggle.setAttribute('aria-pressed', String(keysPreferred));
    updateEffectsSummary();
  });

  micGainSlider.addEventListener('input', () => {
    micGain = Number(micGainSlider.value) || 0;
    localStorage.setItem('snapx.micGain', String(micGain));
    if (micGainNode && audioContext) micGainNode.gain.setTargetAtTime(micGain / 100, audioContext.currentTime, 0.02);
    updateMicStatus();
  });

  systemGainSlider.addEventListener('input', () => {
    systemGain = Number(systemGainSlider.value) || 0;
    localStorage.setItem('snapx.systemGain', String(systemGain));
    if (systemGainNode && audioContext) systemGainNode.gain.setTargetAtTime(systemGain / 100, audioContext.currentTime, 0.02);
    updateSystemStatus();
  });

  chapterAddBtn.addEventListener('click', addChapter);
  chapterQuickBtn.addEventListener('click', addChapter);
  chapterName.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') {
      event.preventDefault();
      addChapter();
    }
  });
  chapterList.addEventListener('click', (event) => {
    const button = event.target.closest('[data-chapter-remove]');
    if (!button || recording) return;
    chapters.splice(Number(button.dataset.chapterRemove), 1);
    renderChapters();
  });

  startBtn.addEventListener('click', startRecording);
  stopBtn.addEventListener('click', () => stopRecording(mode === 'replay' || mode === 'auto' ? false : true));
  pauseBtn.addEventListener('click', () => setPaused(!paused));
  clipButtons.forEach((button) => {
    button.addEventListener('click', () => saveClip(Number(button.dataset.clipSave) === 30 ? 30 : 10));
  });
  clipUnsubscribe = window.snapx.recordings.onClipRequest((payload) => {
    const seconds = Number(payload?.seconds) === 30 ? 30 : 10;
    if (recording && clipBuffer) {
      if (mode === 'auto') markAutoEvent({ seconds });
      else saveClip(seconds);
    } else {
      toast('Instant replay is off', { type: 'info', detail: 'Start the replay buffer from Record → Replay.' });
    }
  });
  autoMarkUnsubscribe = window.snapx.recordings.onAutoMark(() => {
    if (mode === 'auto' && recording) markAutoEvent();
    else toast('AutoClip is off', { type: 'info', detail: 'Start the AutoClip watcher from the AutoClip page.' });
  });
  cancelBtn.addEventListener('click', async () => {
    if (recording) {
      if (mode === 'replay' || mode === 'auto') {
        await stopRecording(false);
        modal.close();
        return;
      }
      const yes = await confirmDialog({ title: 'Stop recording?', message: 'The current recording will be discarded.', confirmLabel: 'Discard', danger: true });
      if (yes) {
        await stopRecording(false);
        modal.close();
      }
    } else {
      modal.close();
    }
  });

  const keyHandler = (event) => {
    const active = document.activeElement;
    if (active && ['INPUT', 'TEXTAREA', 'SELECT'].includes(active.tagName)) return;
    if (event.key.toLowerCase() === 'p' && recording) {
      event.preventDefault();
      setPaused(!paused);
      return;
    }
    if (event.key.toLowerCase() === 'c' && recording && mode === 'video') {
      event.preventDefault();
      addChapter();
      return;
    }
    if (event.key === 'Escape' && recording) {
      event.preventDefault();
      stopRecording(mode === 'replay' || mode === 'auto' ? false : true);
    }
  };
  document.addEventListener('keydown', keyHandler);
  modal.onClose = async () => {
    document.removeEventListener('keydown', keyHandler);
    window.removeEventListener('resize', updateWebcamPreviewStyle);
    if (clipUnsubscribe) {
      clipUnsubscribe();
      clipUnsubscribe = null;
    }
    if (autoMarkUnsubscribe) {
      autoMarkUnsubscribe();
      autoMarkUnsubscribe = null;
    }
    if (recording) await stopRecording(false);
    window.snapx.recordings.setClipActive(false).catch(() => {});
    window.snapx.recordings.setAutoActive(false).catch(() => {});
    cleanupStream();
    stopWebcamStream();
    webcamVideo?.remove();
    webcamVideo = null;
  };
}
