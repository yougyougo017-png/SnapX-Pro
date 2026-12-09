export const AUTO_BUFFER_OPTIONS = [
  { seconds: 30, label: '30 seconds' },
  { seconds: 60, label: '60 seconds' },
  { seconds: 90, label: '90 seconds' },
  { seconds: 180, label: '3 minutes' },
  { seconds: 300, label: '5 minutes' }
];

export const AUTO_SENSITIVITY_OPTIONS = [
  { id: 'low', label: 'Low · only big moments' },
  { id: 'balanced', label: 'Balanced · recommended' },
  { id: 'high', label: 'High · catch everything' }
];

export const AUTO_ROLL_OPTIONS = [5, 10, 15, 20, 25, 30, 45, 55];

export const AUTO_EVENT_LABELS = [
  'Multi-kill',
  'Kill streak',
  'Ace / Team wipe',
  'Clutch',
  'Headshot',
  'Victory',
  'Boss kill',
  'Speedrun PB',
  'Jump scare',
  'Funny moment',
  'Loud reaction',
  'Rage moment',
  'Stream highlight',
  'Achievement',
  'Record-breaking stat',
  'Custom event'
];

export const DEFAULT_AUTOCLIP_SETTINGS = {
  bufferSeconds: 60,
  preRollSeconds: 15,
  postRollSeconds: 15,
  sensitivity: 'balanced',
  detectAudio: true,
  detectLoud: true,
  autoSave: true,
  game: ''
};

const SENSITIVITY_PROFILES = {
  low: { spikeRatio: 3, minLevel: 0.1, loudLevel: 0.62 },
  balanced: { spikeRatio: 2.2, minLevel: 0.07, loudLevel: 0.44 },
  high: { spikeRatio: 1.6, minLevel: 0.045, loudLevel: 0.32 }
};

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, Number(value) || 0));
}

function nearestOption(value, options) {
  const wanted = Number(value) || options[0];
  return options.reduce((best, option) => (
    Math.abs(option - wanted) < Math.abs(best - wanted) ? option : best
  ), options[0]);
}

function nearestBuffer(value) {
  return nearestOption(value || DEFAULT_AUTOCLIP_SETTINGS.bufferSeconds, AUTO_BUFFER_OPTIONS.map((option) => option.seconds));
}

function nearestRoll(value, maxSeconds) {
  const allowed = AUTO_ROLL_OPTIONS.filter((seconds) => seconds <= maxSeconds);
  return nearestOption(value ?? DEFAULT_AUTOCLIP_SETTINGS.preRollSeconds, allowed.length ? allowed : [5]);
}

export function normalizeAutoclipSettings(raw = {}) {
  const bufferSeconds = nearestBuffer(raw.bufferSeconds);
  const maxRoll = Math.max(5, bufferSeconds - 5);
  return {
    bufferSeconds,
    preRollSeconds: nearestRoll(raw.preRollSeconds, maxRoll),
    postRollSeconds: nearestRoll(raw.postRollSeconds, maxRoll),
    sensitivity: SENSITIVITY_PROFILES[raw.sensitivity] ? raw.sensitivity : DEFAULT_AUTOCLIP_SETTINGS.sensitivity,
    detectAudio: raw.detectAudio !== false,
    detectLoud: raw.detectLoud !== false,
    autoSave: raw.autoSave !== false,
    game: String(raw.game || '').trim().slice(0, 60)
  };
}

export function confidenceLabel(score) {
  const value = clamp(score, 1, 5);
  if (value >= 5) return 'Amazing clip';
  if (value >= 4) return 'Good clip';
  if (value >= 3) return 'Interesting moment';
  if (value >= 2) return 'Low confidence';
  return 'Noise';
}

export function eventOffsetLabel(offsetMs) {
  const total = Math.max(0, Math.round(Number(offsetMs) / 1000));
  const minutes = Math.floor(total / 60);
  const seconds = total % 60;
  return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
}

export function autoTriggerLabel(trigger, fallback = 'Highlight') {
  if (trigger === 'audio') return 'Audio spike';
  if (trigger === 'loud') return 'Loud reaction';
  if (trigger === 'manual') return 'Manual highlight';
  if (trigger === 'custom') return fallback || 'Custom event';
  return fallback;
}

export class AudioEventDetector {
  constructor({ sensitivity = 'balanced', kind = 'audio', cooldownMs = 7000 } = {}) {
    const profile = SENSITIVITY_PROFILES[sensitivity] || SENSITIVITY_PROFILES.balanced;
    this.spikeRatio = profile.spikeRatio;
    this.minLevel = profile.minLevel;
    this.loudLevel = profile.loudLevel;
    this.kind = kind === 'loud' ? 'loud' : 'audio';
    this.cooldownMs = cooldownMs;
    this.baseline = 0.02;
    this.lastLevel = 0;
    this.lastEventAt = -Infinity;
  }

  push(level, time = Date.now()) {
    const value = clamp(level, 0, 1);
    const previous = this.lastLevel;
    this.lastLevel = value;
    const quietEnough = value < Math.max(this.baseline * 1.7, this.minLevel);
    if (quietEnough) this.baseline += (value - this.baseline) * 0.06;
    const ratio = value / Math.max(0.015, this.baseline);
    const ready = time - this.lastEventAt >= this.cooldownMs;
    let event = null;
    if (this.kind === 'loud') {
      if (ready && value >= this.loudLevel && previous < this.loudLevel * 0.85) {
        event = {
          type: 'loud',
          label: 'Loud reaction',
          confidence: value >= this.loudLevel * 1.6 ? 5 : value >= this.loudLevel * 1.25 ? 4 : 3,
          level: value,
          ratio,
          time
        };
      }
    } else if (ready && value >= this.minLevel && ratio >= this.spikeRatio && previous < value * 0.72) {
      event = {
        type: 'audio',
        label: 'Audio spike',
        confidence: ratio >= this.spikeRatio * 2.2 ? 5 : ratio >= this.spikeRatio * 1.5 ? 4 : 3,
        level: value,
        ratio,
        time
      };
    }
    if (event) this.lastEventAt = time;
    return event;
  }

  reset() {
    this.baseline = 0.02;
    this.lastLevel = 0;
    this.lastEventAt = -Infinity;
  }
}
