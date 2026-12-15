const LOWERCASE = 'abcdefghijklmnopqrstuvwxyz';
const UPPERCASE = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
const NUMBERS = '0123456789';
const SYMBOLS = '!@#$%^&*()-_=+[]{};:,.?/';
const AMBIGUOUS = /[Il1O0o]/g;

export const PASSWORD_LENGTH_MIN = 8;
export const PASSWORD_LENGTH_MAX = 64;

export const DEFAULT_PASSWORD_OPTIONS = Object.freeze({
  length: 20,
  lower: true,
  upper: true,
  numbers: true,
  symbols: true,
  avoidAmbiguous: true
});

function clampLength(value) {
  const number = Math.round(Number(value));
  if (!Number.isFinite(number)) return DEFAULT_PASSWORD_OPTIONS.length;
  return Math.max(PASSWORD_LENGTH_MIN, Math.min(PASSWORD_LENGTH_MAX, number));
}

function randomInt(max) {
  if (!Number.isFinite(max) || max <= 0) return 0;
  const cryptoApi = globalThis.crypto;
  if (!cryptoApi?.getRandomValues) throw new Error('Secure random generator unavailable');
  const limit = Math.floor(0x100000000 / max) * max;
  const buffer = new Uint32Array(1);
  do {
    cryptoApi.getRandomValues(buffer);
  } while (buffer[0] >= limit);
  return buffer[0] % max;
}

function shuffled(value) {
  const chars = value.split('');
  for (let index = chars.length - 1; index > 0; index -= 1) {
    const swap = randomInt(index + 1);
    [chars[index], chars[swap]] = [chars[swap], chars[index]];
  }
  return chars.join('');
}

export function generatePassword(options = {}) {
  const settings = { ...DEFAULT_PASSWORD_OPTIONS, ...options };
  const length = clampLength(settings.length);
  const sets = [];
  if (settings.lower !== false) sets.push(LOWERCASE);
  if (settings.upper) sets.push(UPPERCASE);
  if (settings.numbers) sets.push(NUMBERS);
  if (settings.symbols) sets.push(SYMBOLS);
  if (!sets.length) sets.push(LOWERCASE);

  const cleaned = sets
    .map((set) => (settings.avoidAmbiguous ? set.replace(AMBIGUOUS, '') : set))
    .filter(Boolean);

  if (!cleaned.length) cleaned.push(LOWERCASE);
  const pool = cleaned.join('');
  const chars = cleaned.slice(0, length).map((set) => set[randomInt(set.length)]);
  while (chars.length < length) chars.push(pool[randomInt(pool.length)]);
  return shuffled(chars.join('')).slice(0, length);
}

export function passwordStrength(value, options = {}) {
  const password = String(value || '');
  if (!password) return { score: 0, label: 'Not set', percent: 0, entropy: 0 };
  let pool = 0;
  if (/[a-z]/.test(password)) pool += 26;
  if (/[A-Z]/.test(password)) pool += 26;
  if (/\d/.test(password)) pool += 10;
  if (/[^a-zA-Z0-9]/.test(password)) pool += 33;
  const unique = new Set(password).size;
  const effectiveLength = options.generated
    ? password.length
    : password.length + Math.max(0, unique - 4) * 0.7;
  const entropy = Math.round(effectiveLength * Math.log2(Math.max(pool, 2)));
  const score = entropy < 32 ? 1 : entropy < 52 ? 2 : entropy < 76 ? 3 : 4;
  return {
    score,
    label: ['Not set', 'Weak', 'Fair', 'Strong', 'Excellent'][score],
    percent: Math.min(100, Math.max(8, Math.round((entropy / 110) * 100))),
    entropy
  };
}

export function strengthTone(score) {
  if (score >= 4) return 'great';
  if (score === 3) return 'strong';
  if (score === 2) return 'fair';
  if (score === 1) return 'weak';
  return 'empty';
}
