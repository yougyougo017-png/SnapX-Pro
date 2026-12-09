import { icon } from '../icons.js';
import {
  escapeHtml,
  errorText,
  formatBytes,
  timeAgo,
  toast,
  openModal,
  closeModal,
  confirmDialog,
  setBusy
} from '../ui.js';

const CATEGORIES = [
  { id: 'login', label: 'Logins', icon: 'key' },
  { id: 'email', label: 'Email', icon: 'send' },
  { id: 'bank', label: 'Banking', icon: 'database' },
  { id: 'social', label: 'Social', icon: 'globe' },
  { id: 'work', label: 'Work', icon: 'layout' },
  { id: 'other', label: 'Other', icon: 'file' }
];

const CATEGORY_MAP = Object.fromEntries(CATEGORIES.map((entry) => [entry.id, entry]));

const vaultUi = {
  search: '',
  category: 'all',
  sort: 'updated',
  revealed: new Set()
};

function categoryFor(entry) {
  return CATEGORY_MAP[entry?.category] || CATEGORY_MAP.login;
}

function strengthFor(value) {
  const password = String(value || '');
  if (!password) return { score: 0, label: 'Not set', percent: 0, entropy: 0 };
  let pool = 0;
  if (/[a-z]/.test(password)) pool += 26;
  if (/[A-Z]/.test(password)) pool += 26;
  if (/\d/.test(password)) pool += 10;
  if (/[^a-zA-Z0-9]/.test(password)) pool += 33;
  const unique = new Set(password).size;
  const effectiveLength = password.length + Math.max(0, unique - 4) * 0.7;
  const entropy = Math.round(effectiveLength * Math.log2(Math.max(pool, 2)));
  const score = entropy < 32 ? 1 : entropy < 52 ? 2 : entropy < 76 ? 3 : 4;
  return {
    score,
    label: ['Not set', 'Weak', 'Fair', 'Strong', 'Excellent'][score],
    percent: Math.min(100, Math.max(8, Math.round((entropy / 110) * 100))),
    entropy
  };
}

function strengthTone(score) {
  if (score >= 4) return 'great';
  if (score === 3) return 'strong';
  if (score === 2) return 'fair';
  if (score === 1) return 'weak';
  return 'empty';
}

function randomInt(max) {
  if (max <= 0) return 0;
  const cryptoApi = window.crypto;
  if (!cryptoApi?.getRandomValues) return Math.floor(Math.random() * max);
  const limit = Math.floor(0xFFFFFFFF / max) * max;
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

function generatePassword(options = {}) {
  const length = Math.max(8, Math.min(64, Number(options.length) || 20));
  const sets = [];
  if (options.lower !== false) sets.push('abcdefghijklmnopqrstuvwxyz');
  if (options.upper) sets.push('ABCDEFGHIJKLMNOPQRSTUVWXYZ');
  if (options.numbers) sets.push('0123456789');
  if (options.symbols) sets.push('!@#$%^&*()-_=+[]{};:,.?/');
  if (!sets.length) sets.push('abcdefghijklmnopqrstuvwxyz');
  const avoid = options.avoidAmbiguous ? /[Il1O0o]/g : null;
  const cleaned = sets.map((set) => (avoid ? set.replace(avoid, '') : set)).filter(Boolean);
  const pool = cleaned.join('');
  const chars = cleaned.map((set) => set[randomInt(set.length)]);
  while (chars.length < length) chars.push(pool[randomInt(pool.length)]);
  return shuffled(chars.join('')).slice(0, length);
}

function normalizeUrl(value) {
  const url = String(value || '').trim();
  if (!url) return '';
  if (/^[a-z][a-z0-9+.-]*:/i.test(url)) return url;
  return `https://${url}`;
}

function openableUrl(value) {
  const url = normalizeUrl(value);
  return /^https?:\/\//i.test(url) ? url : '';
}

function hostLabel(value) {
  const url = openableUrl(value);
  if (!url) return '';
  try {
    return new URL(url).hostname.replace(/^www\./i, '');
  } catch {
    return '';
  }
}

function paintStrength(element, password) {
  if (!element) return;
  const strength = strengthFor(password);
  const tone = strengthTone(strength.score);
  const bar = element.querySelector('i');
  const label = element.querySelector('[data-strength-label]');
  if (bar) {
    bar.style.width = `${strength.percent}%`;
    bar.dataset.tone = tone;
  }
  if (label) {
    label.textContent = strength.label;
    label.dataset.tone = tone;
  }
  element.dataset.tone = tone;
}

function strengthMarkup() {
  return `
    <div class="vault-strength" data-vault-strength>
      <div class="vault-strength-bar"><i data-tone="empty" style="width:0%"></i></div>
      <div class="vault-strength-copy"><span>Password strength</span><b data-strength-label data-tone="empty">Not set</b></div>
    </div>
  `;
}

function revealButton(label = 'Show password') {
  return `<button class="vault-field-reveal" type="button" data-toggle-secret aria-label="${escapeHtml(label)}">${icon('eye', 14)}</button>`;
}

function showInlineError(element, message) {
  if (!element) return;
  element.hidden = !message;
  element.innerHTML = message ? `${icon('alert', 14)}<span>${escapeHtml(message)}</span>` : '';
}

function pageHeadMarkup(statusLabel = '') {
  return `
    <div class="page-head">
      <div class="page-head-copy">
        <div class="eyebrow"><span class="eyebrow-dot"></span>Password vault<span class="line"></span>Local only</div>
        <h1 class="page-title">Every password, <span class="grad">under lock and key.</span></h1>
        <p class="page-sub">AES-256-GCM encryption with a master password that never leaves this device. No cloud, no sync, no recovery backdoor.</p>
      </div>
      <div class="page-actions">
        ${statusLabel || `<span class="pill gold">${icon('shieldCheck', 11)} Encrypted on this device</span>`}
      </div>
    </div>
  `;
}

async function resetVaultFlow(ctx, api) {
  const modal = openModal({
    title: 'Reset the password vault?',
    subtitle: 'This permanently deletes every credential in the vault. The encrypted vault file is removed from this device.',
    size: 'sm',
    content: `
      <div class="notice notice-error">${icon('alert', 15)}<span>There is no undo and no backup inside SnapX. Only continue if you accept losing the vault contents.</span></div>
      <div class="field mt-16">
        <label class="field-label" for="vault-reset-confirm">Type <b>DELETE</b> to confirm</label>
        <input class="input" id="vault-reset-confirm" data-reset-confirm autocomplete="off" spellcheck="false" placeholder="DELETE">
      </div>
    `,
    footer: `
      <button class="btn btn-secondary" data-reset-cancel type="button">Cancel</button>
      <span class="modal-foot-spacer"></span>
      <button class="btn btn-danger" data-reset-confirm-action type="button" disabled>${icon('trash', 14)} Reset vault</button>
    `
  });
  const input = modal.modal.querySelector('[data-reset-confirm]');
  const action = modal.modal.querySelector('[data-reset-confirm-action]');
  input?.addEventListener('input', () => {
    action.disabled = input.value !== 'DELETE';
  });
  modal.modal.querySelector('[data-reset-cancel]')?.addEventListener('click', () => modal.close());
  action?.addEventListener('click', async () => {
    if (input.value !== 'DELETE') return;
    setBusy(action, true, 'Removing…');
    try {
      await api.reset('DELETE');
      vaultUi.revealed.clear();
      modal.close();
      toast('Password vault reset', { type: 'success', detail: 'Create a new master password when you are ready.' });
      ctx.rerenderCurrent();
    } catch (error) {
      setBusy(action, false);
      toast(errorText(error, 'Could not reset the vault'), { type: 'error' });
    }
  });
  setTimeout(() => input?.focus(), 80);
}

function renderCreate(ctx, root, api, status) {
  root.innerHTML = `
    <div class="page vault-page">
      ${pageHeadMarkup()}
      <div class="vault-onboard">
        <section class="vault-onboard-hero card gold-edge">
          <div class="vault-onboard-glow"></div>
          <span class="vault-big-icon">${icon('vault', 34)}</span>
          <div class="eyebrow"><span class="eyebrow-dot"></span>Private by design</div>
          <h2>A vault that answers<br>only to you.</h2>
          <p>Your credentials are encrypted before they touch disk. SnapX never sends them anywhere, never logs them, and cannot reset your master password.</p>
          <div class="vault-feature-list">
            <div>${icon('shieldCheck', 15)}<span><b>AES-256-GCM</b><small>Authenticated encryption for every change</small></span></div>
            <div>${icon('key', 15)}<span><b>scrypt key derivation</b><small>Slow by design, resistant to bulk guessing</small></span></div>
            <div>${icon('lock', 15)}<span><b>5-minute auto-lock</b><small>The key is wiped from memory when idle</small></span></div>
          </div>
          <div class="vault-encryption-note">
            ${icon('info', 13)}
            <span>Vault file: <b>${status.bytes ? formatBytes(status.bytes) : 'not created yet'}</b> in Electron's private app data folder.</span>
          </div>
        </section>
        <section class="vault-onboard-form card">
          <div class="vault-form-mark">${icon('lock', 22)}</div>
          <h2>Create your vault</h2>
          <p>Choose a master password you will not forget. There is no recovery key and no reset email.</p>
          <form data-vault-create class="vault-form" novalidate>
            <div class="field">
              <label class="field-label" for="vault-master">Master password</label>
              <div class="vault-secret-field">
                <input class="input" id="vault-master" data-master type="password" autocomplete="new-password" spellcheck="false" placeholder="At least 10 characters">
                ${revealButton()}
              </div>
            </div>
            <div class="field">
              <label class="field-label" for="vault-master-confirm">Confirm master password</label>
              <div class="vault-secret-field">
                <input class="input" id="vault-master-confirm" data-confirm type="password" autocomplete="new-password" spellcheck="false" placeholder="Repeat the password">
                ${revealButton()}
              </div>
            </div>
            ${strengthMarkup()}
            <label class="vault-ack">
              <input type="checkbox" data-vault-ack>
              <span>I understand that if I forget this password, the vault cannot be recovered.</span>
            </label>
            <div class="notice notice-error" data-vault-error hidden></div>
            <button class="btn btn-primary btn-lg btn-block" data-vault-create-submit type="submit">${icon('vault', 16)} Create encrypted vault</button>
          </form>
          <p class="vault-fineprint">${icon('hardDrive', 11)} Stored as <span class="mono">vault.json</span> in SnapX Pro's user data folder.</p>
        </section>
      </div>
    </div>
  `;

  const master = root.querySelector('[data-master]');
  const confirm = root.querySelector('[data-confirm]');
  const errorBox = root.querySelector('[data-vault-error]');
  const form = root.querySelector('[data-vault-create]');
  const strength = root.querySelector('[data-vault-strength]');

  root.querySelectorAll('[data-toggle-secret]').forEach((button) => {
    button.addEventListener('click', () => {
      const input = button.closest('.vault-secret-field')?.querySelector('input');
      if (!input) return;
      const showing = input.type === 'text';
      input.type = showing ? 'password' : 'text';
      button.innerHTML = icon(showing ? 'eye' : 'eyeOff', 14);
      button.setAttribute('aria-label', showing ? 'Show password' : 'Hide password');
    });
  });

  master?.addEventListener('input', () => paintStrength(strength, master.value));
  master?.focus();

  form?.addEventListener('submit', async (event) => {
    event.preventDefault();
    const password = master.value;
    if (password.length < 10) {
      showInlineError(errorBox, 'Use at least 10 characters for your master password.');
      master.focus();
      return;
    }
    if (password !== confirm.value) {
      showInlineError(errorBox, 'The two master passwords do not match.');
      confirm.focus();
      return;
    }
    if (!root.querySelector('[data-vault-ack]').checked) {
      showInlineError(errorBox, 'Confirm that you understand there is no recovery.');
      return;
    }
    showInlineError(errorBox, '');
    const button = root.querySelector('[data-vault-create-submit]');
    setBusy(button, true, 'Encrypting…');
    try {
      await api.create(password);
      master.value = '';
      confirm.value = '';
      vaultUi.revealed.clear();
      toast('Password vault created', { type: 'success', detail: 'Unlocked and ready on this device.' });
      ctx.rerenderCurrent();
    } catch (error) {
      setBusy(button, false);
      showInlineError(errorBox, errorText(error, 'Could not create the vault.'));
    }
  });
}

function renderUnlock(ctx, root, api, status) {
  root.innerHTML = `
    <div class="page vault-page">
      ${pageHeadMarkup()}
      <div class="vault-locked-wrap">
        <section class="vault-locked-card card gold-edge">
          <div class="vault-locked-glow"></div>
          <span class="vault-locked-icon">${icon('lock', 30)}<i></i></span>
          <div class="eyebrow"><span class="eyebrow-dot"></span>Vault locked</div>
          <h2>Welcome back.</h2>
          <p>Enter your master password to decrypt the vault in memory. It stays unlocked for 5 minutes after your last action.</p>
          <form data-vault-unlock class="vault-unlock-form" novalidate>
            <div class="vault-secret-field">
              <input class="input" data-unlock-password type="password" autocomplete="current-password" spellcheck="false" placeholder="Master password" aria-label="Master password">
              ${revealButton()}
            </div>
            <button class="btn btn-primary btn-lg" data-unlock-submit type="submit">${icon('key', 16)} Unlock</button>
          </form>
          <div class="notice notice-error" data-vault-error hidden></div>
          <div class="vault-locked-meta">
            ${status.updatedAt ? `<span>${icon('history', 10)} Updated ${escapeHtml(timeAgo(status.updatedAt))}</span>` : ''}
            <span>${icon('shieldCheck', 10)} AES-256-GCM</span>
            <span>${icon('hardDrive', 10)} ${status.bytes ? escapeHtml(formatBytes(status.bytes)) : 'Local file'}</span>
          </div>
        </section>
        <div class="vault-locked-side">
          <div class="vault-mini-card card">
            <span>${icon('lock', 16)}</span>
            <div><b>No recovery backdoor</b><small>SnapX cannot see or reset your master password. Reset the vault only if you accept losing its contents.</small></div>
          </div>
          <button class="vault-reset-link" data-vault-reset type="button">${icon('trash', 12)} Reset the vault instead</button>
        </div>
      </div>
    </div>
  `;

  const password = root.querySelector('[data-unlock-password]');
  const errorBox = root.querySelector('[data-vault-error]');
  const form = root.querySelector('[data-vault-unlock]');

  root.querySelector('[data-toggle-secret]')?.addEventListener('click', (event) => {
    const button = event.currentTarget;
    const showing = password.type === 'text';
    password.type = showing ? 'password' : 'text';
    button.innerHTML = icon(showing ? 'eye' : 'eyeOff', 14);
  });

  form?.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (!password.value) {
      showInlineError(errorBox, 'Enter your master password.');
      password.focus();
      return;
    }
    showInlineError(errorBox, '');
    const button = root.querySelector('[data-unlock-submit]');
    setBusy(button, true, 'Decrypting…');
    try {
      await api.unlock(password.value);
      password.value = '';
      vaultUi.revealed.clear();
      toast('Vault unlocked', { type: 'success', detail: 'Auto-locks after 5 minutes idle.' });
      ctx.rerenderCurrent();
    } catch (error) {
      setBusy(button, false);
      showInlineError(errorBox, errorText(error, 'Could not unlock the vault.'));
      password.select();
    }
  });

  root.querySelector('[data-vault-reset]')?.addEventListener('click', () => resetVaultFlow(ctx, api));
  setTimeout(() => password?.focus(), 80);
}

function matchingEntries(entries) {
  const query = vaultUi.search.trim().toLowerCase();
  return entries
    .filter((entry) => {
      if (vaultUi.category === 'favorites') {
        if (!entry.favorite) return false;
      } else if (vaultUi.category !== 'all' && entry.category !== vaultUi.category) {
        return false;
      }
      if (!query) return true;
      const haystack = [entry.title, entry.username, entry.url, entry.notes, entry.category].join(' ').toLowerCase();
      return haystack.includes(query);
    })
    .sort((left, right) => {
      if (vaultUi.sort === 'title') return left.title.localeCompare(right.title, undefined, { sensitivity: 'base' });
      if (vaultUi.sort === 'created') return String(right.createdAt).localeCompare(String(left.createdAt));
      return String(right.updatedAt).localeCompare(String(left.updatedAt));
    });
}

function securityStats(entries) {
  const counts = new Map();
  for (const entry of entries) {
    if (!entry.password) continue;
    counts.set(entry.password, (counts.get(entry.password) || 0) + 1);
  }
  const weak = entries.filter((entry) => entry.password && strengthFor(entry.password).score <= 1).length;
  const reused = entries.filter((entry) => entry.password && (counts.get(entry.password) || 0) > 1).length;
  const favorites = entries.filter((entry) => entry.favorite).length;
  return { weak, reused, favorites };
}

function rowMarkup(entry) {
  const category = categoryFor(entry);
  const strength = strengthFor(entry.password);
  const revealed = vaultUi.revealed.has(entry.id);
  const host = hostLabel(entry.url);
  return `
    <article class="vault-row ${entry.favorite ? 'is-favorite' : ''}" data-vault-id="${escapeHtml(entry.id)}">
      <span class="vault-row-avatar tone-${escapeHtml(category.id)}">${icon(category.icon, 17)}</span>
      <div class="vault-row-main">
        <div class="vault-row-title">
          <b>${escapeHtml(entry.title)}</b>
          ${entry.favorite ? `<span class="vault-star">${icon('starFill', 10)}</span>` : ''}
          <span class="vault-category-badge">${escapeHtml(category.label)}</span>
        </div>
        <div class="vault-row-sub">
          ${entry.username
            ? `<button class="vault-inline-action" data-vault-action="copy-username" type="button" title="Copy username">${icon('copy', 9)}<span>${escapeHtml(entry.username)}</span></button>`
            : '<span class="vault-row-empty">No username</span>'}
          ${host
            ? `<button class="vault-inline-action" data-vault-action="open-url" type="button" title="Open website">${icon('external', 9)}<span>${escapeHtml(host)}</span></button>`
            : ''}
          ${entry.notes ? `<span class="vault-note-dot" title="Has notes">${icon('file', 9)} Note</span>` : ''}
        </div>
      </div>
      <div class="vault-row-secret">
        <span class="vault-password ${revealed ? 'revealed' : ''}">${entry.password ? (revealed ? escapeHtml(entry.password) : '••••••••••') : '<i>No password</i>'}</span>
        ${entry.password ? `
          <button class="icon-btn sm" data-vault-action="reveal" type="button" title="${revealed ? 'Hide password' : 'Reveal password'}">${icon(revealed ? 'eyeOff' : 'eye', 13)}</button>
          <button class="icon-btn sm" data-vault-action="copy-password" type="button" title="Copy password">${icon('copy', 13)}</button>
        ` : ''}
      </div>
      <div class="vault-row-side">
        <span class="vault-strength-dot" data-tone="${strengthTone(strength.score)}" title="${escapeHtml(strength.label)} · ${strength.entropy} bits"></span>
        <span class="vault-row-time">${escapeHtml(timeAgo(entry.updatedAt))}</span>
        <div class="vault-row-actions">
          <button class="icon-btn sm ${entry.favorite ? 'active' : ''}" data-vault-action="favorite" type="button" title="${entry.favorite ? 'Remove favorite' : 'Favorite'}">${icon(entry.favorite ? 'starFill' : 'star', 13)}</button>
          <button class="icon-btn sm" data-vault-action="edit" type="button" title="Edit credential">${icon('editor', 13)}</button>
          <button class="icon-btn sm danger-hover" data-vault-action="delete" type="button" title="Delete credential">${icon('trash', 13)}</button>
        </div>
      </div>
    </article>
  `;
}

function emptyListMarkup() {
  return `
    <div class="vault-empty">
      <span class="vault-empty-icon">${icon(vaultUi.search ? 'search' : 'key', 25)}</span>
      <b>${vaultUi.search ? 'No matching credentials' : 'No credentials here yet'}</b>
      <p>${vaultUi.search ? 'Try a different title, username, or website.' : 'Add a login, email account, bank card note, or anything else you want encrypted.'}</p>
      <button class="btn btn-primary btn-sm" data-vault-add type="button">${icon('plus', 13)} Add credential</button>
    </div>
  `;
}

function renderWorkspace(ctx, root, api, session) {
  let entries = Array.isArray(session.entries) ? session.entries : [];
  const stats = securityStats(entries);
  const categoryCounts = Object.fromEntries(CATEGORIES.map((category) => [
    category.id,
    entries.filter((entry) => entry.category === category.id).length
  ]));

  root.innerHTML = `
    <div class="page vault-page">
      <div class="page-head">
        <div class="page-head-copy">
          <div class="eyebrow"><span class="eyebrow-dot"></span>Password vault<span class="line"></span>Unlocked</div>
          <h1 class="page-title">Every password, <span class="grad">under lock and key.</span></h1>
          <p class="page-sub">${entries.length} credential${entries.length === 1 ? '' : 's'} encrypted on this device. Auto-locks after 5 minutes idle.</p>
        </div>
        <div class="page-actions">
          <span class="pill green">${icon('shieldCheck', 11)} Unlocked locally</span>
          <button class="btn btn-secondary" data-vault-generate type="button">${icon('wand', 14)} Generator</button>
          <button class="btn btn-primary" data-vault-add type="button">${icon('plus', 14)} Add credential</button>
          <button class="icon-btn lg" data-vault-lock type="button" title="Lock vault">${icon('lock', 17)}</button>
        </div>
      </div>

      <div class="vault-layout">
        <aside class="vault-side card">
          <div class="vault-side-head">
            <span class="vault-side-icon">${icon('vault', 18)}</span>
            <div><b>My vault</b><small>${entries.length} item${entries.length === 1 ? '' : 's'}</small></div>
          </div>
          <div class="vault-filter-list">
            <button class="vault-filter ${vaultUi.category === 'all' ? 'active' : ''}" data-vault-filter="all" type="button">
              <span>${icon('grid', 13)} All items</span><b>${entries.length}</b>
            </button>
            ${CATEGORIES.map((category) => `
              <button class="vault-filter ${vaultUi.category === category.id ? 'active' : ''}" data-vault-filter="${category.id}" type="button">
                <span>${icon(category.icon, 13)} ${category.label}</span><b>${categoryCounts[category.id]}</b>
              </button>
            `).join('')}
            <button class="vault-filter ${vaultUi.category === 'favorites' ? 'active' : ''}" data-vault-filter="favorites" type="button">
              <span>${icon('star', 13)} Favorites</span><b>${stats.favorites}</b>
            </button>
          </div>
          <div class="vault-security-card">
            <div class="vault-security-head">${icon('shieldCheck', 15)}<b>Vault health</b></div>
            <div class="vault-security-grid">
              <div><span class="${stats.weak ? 'danger' : 'success'}">${stats.weak}</span><small>Weak</small></div>
              <div><span class="${stats.reused ? 'danger' : 'success'}">${stats.reused}</span><small>Reused</small></div>
              <div><span class="success">${stats.favorites}</span><small>Starred</small></div>
            </div>
            <p>${stats.weak || stats.reused ? 'Use the generator for a unique password on every account.' : 'No weak or reused passwords detected.'}</p>
          </div>
          <div class="vault-side-foot">
            <div class="vault-auto-lock">${icon('timer', 12)}<span>Locks after 5 min idle</span></div>
            <button class="vault-side-link" data-vault-settings type="button">${icon('settings', 12)} Vault settings</button>
          </div>
        </aside>

        <section class="vault-main">
          <div class="vault-toolbar card">
            <label class="search-input vault-search">
              ${icon('search', 14)}
              <input type="search" data-vault-search placeholder="Search titles, usernames, websites…" value="${escapeHtml(vaultUi.search)}" autocomplete="off" spellcheck="false">
            </label>
            <select class="select vault-sort" data-vault-sort aria-label="Sort credentials">
              <option value="updated" ${vaultUi.sort === 'updated' ? 'selected' : ''}>Recently updated</option>
              <option value="title" ${vaultUi.sort === 'title' ? 'selected' : ''}>Title A–Z</option>
              <option value="created" ${vaultUi.sort === 'created' ? 'selected' : ''}>Newest first</option>
            </select>
          </div>
          <div class="vault-list card" data-vault-list></div>
          <div class="vault-list-foot">
            <span data-vault-count>${entries.length} credentials</span>
            <span>${icon('lock', 10)} Encrypted with AES-256-GCM</span>
          </div>
        </section>
      </div>
    </div>
  `;

  const list = root.querySelector('[data-vault-list]');
  const countLabel = root.querySelector('[data-vault-count]');
  const searchInput = root.querySelector('[data-vault-search]');
  const sortSelect = root.querySelector('[data-vault-sort]');

  const paintList = () => {
    const visible = matchingEntries(entries);
    list.innerHTML = visible.length ? visible.map(rowMarkup).join('') : emptyListMarkup();
    if (countLabel) countLabel.textContent = `${visible.length} of ${entries.length} credential${entries.length === 1 ? '' : 's'}`;
  };

  const findEntry = (id) => entries.find((entry) => entry.id === id) || null;

  const copyText = async (value, message, detail = '') => {
    if (!value) return;
    try {
      await window.snapx?.clipboard.text(value);
      toast(message, { type: 'success', detail });
    } catch {
      toast('Could not copy to clipboard', { type: 'error' });
    }
  };

  const copyPassword = async (entry) => {
    if (!entry?.password) return;
    try {
      const method = window.snapx?.clipboard.secret || window.snapx?.clipboard.text;
      await method(entry.password);
      toast('Password copied', { type: 'success', detail: 'The clipboard clears in 45 seconds if unchanged.' });
    } catch {
      toast('Could not copy the password', { type: 'error' });
    }
  };

  const openAdd = () => {
    openEntryEditor(api, null, (saved) => {
      entries.push(saved);
      paintList();
      ctx.rerenderCurrent();
    });
  };

  list.addEventListener('click', async (event) => {
    const actionButton = event.target.closest('[data-vault-action]');
    const addButton = event.target.closest('[data-vault-add]');
    if (addButton) {
      openAdd();
      return;
    }
    if (!actionButton) return;
    const row = actionButton.closest('[data-vault-id]');
    const entry = findEntry(row?.dataset.vaultId);
    if (!entry) return;
    const action = actionButton.dataset.vaultAction;
    if (action === 'copy-username') {
      await copyText(entry.username, 'Username copied');
    } else if (action === 'copy-password') {
      await copyPassword(entry);
    } else if (action === 'open-url') {
      const url = openableUrl(entry.url);
      if (url) window.snapx?.app.openExternal(url);
    } else if (action === 'reveal') {
      if (vaultUi.revealed.has(entry.id)) vaultUi.revealed.delete(entry.id);
      else vaultUi.revealed.add(entry.id);
      paintList();
    } else if (action === 'favorite') {
      try {
        const saved = await api.save({ ...entry, favorite: !entry.favorite });
        entries = entries.map((item) => (item.id === saved.id ? saved : item));
        paintList();
      } catch (error) {
        toast(errorText(error, 'Could not update the favorite'), { type: 'error' });
      }
    } else if (action === 'edit') {
      openEntryEditor(api, entry, (saved) => {
        entries = entries.map((item) => (item.id === saved.id ? saved : item));
        paintList();
        ctx.rerenderCurrent();
      });
    } else if (action === 'delete') {
      const confirmed = await confirmDialog({
        title: `Delete “${entry.title}”?`,
        message: 'This removes the credential from the encrypted vault. It cannot be undone.',
        confirmLabel: 'Delete credential',
        danger: true
      });
      if (!confirmed) return;
      try {
        await api.remove(entry.id);
        entries = entries.filter((item) => item.id !== entry.id);
        vaultUi.revealed.delete(entry.id);
        paintList();
        toast('Credential deleted', { type: 'success' });
        ctx.rerenderCurrent();
      } catch (error) {
        toast(errorText(error, 'Could not delete the credential'), { type: 'error' });
      }
    }
  });

  root.querySelectorAll('[data-vault-filter]').forEach((button) => {
    button.addEventListener('click', () => {
      vaultUi.category = button.dataset.vaultFilter;
      root.querySelectorAll('[data-vault-filter]').forEach((item) => item.classList.toggle('active', item === button));
      paintList();
    });
  });

  searchInput?.addEventListener('input', () => {
    vaultUi.search = searchInput.value;
    paintList();
  });

  sortSelect?.addEventListener('change', () => {
    vaultUi.sort = sortSelect.value;
    paintList();
  });

  root.querySelectorAll('[data-vault-add]').forEach((button) => {
    if (button.closest('[data-vault-list]')) return;
    button.addEventListener('click', openAdd);
  });

  root.querySelector('[data-vault-generate]')?.addEventListener('click', () => openGenerator());
  root.querySelector('[data-vault-settings]')?.addEventListener('click', () => openVaultSettings(ctx, api));
  root.querySelector('[data-vault-lock]')?.addEventListener('click', async () => {
    try {
      await api.lock();
      vaultUi.revealed.clear();
      toast('Vault locked', { type: 'info' });
      ctx.rerenderCurrent();
    } catch (error) {
      toast(errorText(error, 'Could not lock the vault'), { type: 'error' });
    }
  });

  paintList();

  let lastTouch = 0;
  const touch = () => {
    const now = Date.now();
    if (now - lastTouch < 10000) return;
    lastTouch = now;
    api.touch().catch(() => {});
  };
  document.addEventListener('pointerdown', touch);
  document.addEventListener('keydown', touch);
  api.touch().catch(() => {});

  const unsubscribe = api.onLocked?.((payload = {}) => {
    if (!root.isConnected) return;
    vaultUi.revealed.clear();
    closeModal({ silent: true });
    if (payload.reason === 'idle') {
      toast('Vault auto-locked', { type: 'info', detail: 'The encryption key was cleared after 5 minutes idle.' });
    }
    ctx.rerenderCurrent();
  });

  ctx.onCleanup?.(() => {
    if (typeof unsubscribe === 'function') unsubscribe();
    document.removeEventListener('pointerdown', touch);
    document.removeEventListener('keydown', touch);
  });
}

function openEntryEditor(api, entry, onSaved) {
  const editing = Boolean(entry);
  const content = `
    <form data-vault-entry-form class="vault-entry-form" novalidate>
      <div class="vault-entry-grid">
        <div class="field vault-entry-span">
          <label class="field-label" for="vault-entry-title">Title</label>
          <input class="input" id="vault-entry-title" data-entry-title value="${escapeHtml(entry?.title || '')}" maxlength="120" placeholder="e.g. GitHub, personal email, bank portal" autocomplete="off">
        </div>
        <div class="field">
          <label class="field-label" for="vault-entry-username">Username or email</label>
          <input class="input" id="vault-entry-username" data-entry-username value="${escapeHtml(entry?.username || '')}" maxlength="320" placeholder="you@example.com" autocomplete="off">
        </div>
        <div class="field">
          <label class="field-label" for="vault-entry-category">Category</label>
          <select class="select" id="vault-entry-category" data-entry-category>
            ${CATEGORIES.map((category) => `<option value="${category.id}" ${(entry?.category || 'login') === category.id ? 'selected' : ''}>${category.label}</option>`).join('')}
          </select>
        </div>
        <div class="field vault-entry-span">
          <label class="field-label" for="vault-entry-password">Password</label>
          <div class="vault-secret-field">
            <input class="input" id="vault-entry-password" data-entry-password type="password" value="${escapeHtml(entry?.password || '')}" maxlength="2048" autocomplete="new-password" spellcheck="false" placeholder="Leave blank for a note-only credential">
            ${revealButton()}
            <button class="vault-generate-inline" data-entry-generate type="button" title="Generate a strong password">${icon('wand', 13)} Generate</button>
          </div>
        </div>
        ${strengthMarkup()}
        <div class="field vault-entry-span">
          <label class="field-label" for="vault-entry-url">Website</label>
          <input class="input" id="vault-entry-url" data-entry-url value="${escapeHtml(entry?.url || '')}" maxlength="2048" placeholder="https://github.com" autocomplete="off" spellcheck="false">
        </div>
        <div class="field vault-entry-span">
          <label class="field-label" for="vault-entry-notes">Notes</label>
          <textarea class="textarea" id="vault-entry-notes" data-entry-notes maxlength="10000" rows="4" placeholder="Recovery questions, account numbers, or anything else you want encrypted.">${escapeHtml(entry?.notes || '')}</textarea>
        </div>
      </div>
      <div class="notice notice-error" data-vault-entry-error hidden></div>
    </form>
  `;
  const modal = openModal({
    title: editing ? 'Edit credential' : 'Add a credential',
    subtitle: 'Everything in this form is encrypted together in your local vault.',
    size: 'lg',
    content,
    footer: `
      <button class="btn btn-secondary" data-entry-cancel type="button">Cancel</button>
      <span class="modal-foot-spacer"></span>
      <button class="btn btn-primary" data-entry-save type="button">${icon('check', 14)} ${editing ? 'Save changes' : 'Add credential'}</button>
    `
  });

  const form = modal.modal.querySelector('[data-vault-entry-form]');
  const title = modal.modal.querySelector('[data-entry-title]');
  const username = modal.modal.querySelector('[data-entry-username]');
  const password = modal.modal.querySelector('[data-entry-password]');
  const category = modal.modal.querySelector('[data-entry-category]');
  const url = modal.modal.querySelector('[data-entry-url]');
  const notes = modal.modal.querySelector('[data-entry-notes]');
  const errorBox = modal.modal.querySelector('[data-vault-entry-error]');
  const strength = modal.modal.querySelector('[data-vault-strength]');
  const saveButton = modal.modal.querySelector('[data-entry-save]');

  paintStrength(strength, password.value);

  modal.modal.querySelector('[data-toggle-secret]')?.addEventListener('click', (event) => {
    const button = event.currentTarget;
    const showing = password.type === 'text';
    password.type = showing ? 'password' : 'text';
    button.innerHTML = icon(showing ? 'eye' : 'eyeOff', 14);
  });

  modal.modal.querySelector('[data-entry-generate]')?.addEventListener('click', () => {
    password.value = generatePassword({ length: 20, upper: true, numbers: true, symbols: true, avoidAmbiguous: true });
    password.type = 'text';
    const reveal = modal.modal.querySelector('[data-toggle-secret]');
    if (reveal) reveal.innerHTML = icon('eyeOff', 14);
    paintStrength(strength, password.value);
    password.focus();
  });

  password.addEventListener('input', () => paintStrength(strength, password.value));

  modal.modal.querySelector('[data-entry-cancel]')?.addEventListener('click', () => modal.close());

  form.addEventListener('submit', (event) => {
    event.preventDefault();
    saveButton.click();
  });

  saveButton.addEventListener('click', async () => {
    const payload = {
      ...(entry || {}),
      title: title.value.trim(),
      username: username.value,
      password: password.value,
      category: category.value,
      url: normalizeUrl(url.value),
      notes: notes.value
    };
    if (!payload.title) {
      showInlineError(errorBox, 'Give this credential a title.');
      title.focus();
      return;
    }
    showInlineError(errorBox, '');
    setBusy(saveButton, true, 'Encrypting…');
    try {
      const saved = await api.save(payload);
      modal.close();
      toast(editing ? 'Credential updated' : 'Credential encrypted and saved', { type: 'success' });
      onSaved?.(saved);
    } catch (error) {
      setBusy(saveButton, false);
      showInlineError(errorBox, errorText(error, 'Could not save the credential.'));
    }
  });

  setTimeout(() => title.focus(), 80);
}

function openGenerator() {
  const modal = openModal({
    title: 'Password generator',
    subtitle: 'Created locally with the Web Crypto API. Nothing is saved until you copy it into a credential.',
    size: 'md',
    content: `
      <div class="vault-generator">
        <div class="vault-generator-preview">
          <code data-generator-output></code>
          <button class="icon-btn" data-generator-regenerate type="button" title="Generate another">${icon('rotate', 15)}</button>
        </div>
        <div class="vault-generator-length">
          <div class="field-label"><span>Length</span><b data-generator-length-label>20</b></div>
          <input class="vault-range" data-generator-length type="range" min="8" max="64" value="20">
        </div>
        <div class="vault-generator-options">
          <label class="vault-check"><input type="checkbox" data-generator-option="upper" checked><span>Uppercase</span></label>
          <label class="vault-check"><input type="checkbox" data-generator-option="numbers" checked><span>Numbers</span></label>
          <label class="vault-check"><input type="checkbox" data-generator-option="symbols" checked><span>Symbols</span></label>
          <label class="vault-check"><input type="checkbox" data-generator-option="avoidAmbiguous" checked><span>Avoid look-alikes</span></label>
        </div>
        ${strengthMarkup()}
        <div class="notice">${icon('info', 14)}<span>Use a unique password for every account. A password manager is most useful when one breach cannot unlock the rest.</span></div>
      </div>
    `,
    footer: `
      <button class="btn btn-secondary" data-generator-close type="button">Close</button>
      <span class="modal-foot-spacer"></span>
      <button class="btn btn-primary" data-generator-copy type="button">${icon('copy', 14)} Copy password</button>
    `
  });
  const output = modal.modal.querySelector('[data-generator-output]');
  const lengthInput = modal.modal.querySelector('[data-generator-length]');
  const lengthLabel = modal.modal.querySelector('[data-generator-length-label]');
  const strength = modal.modal.querySelector('[data-vault-strength]');
  const option = (name) => modal.modal.querySelector(`[data-generator-option="${name}"]`)?.checked;
  let current = '';

  const generate = () => {
    current = generatePassword({
      length: Number(lengthInput.value),
      upper: option('upper'),
      numbers: option('numbers'),
      symbols: option('symbols'),
      avoidAmbiguous: option('avoidAmbiguous')
    });
    if (output) output.textContent = current;
    if (lengthLabel) lengthLabel.textContent = String(lengthInput.value);
    const pct = ((Number(lengthInput.value) - 8) / 56) * 100;
    if (lengthInput) lengthInput.style.background = `linear-gradient(90deg, var(--accent) ${pct}%, rgba(255, 255, 255, .09) ${pct}%)`;
    paintStrength(strength, current);
  };

  lengthInput?.addEventListener('input', generate);
  modal.modal.querySelectorAll('[data-generator-option]').forEach((input) => input.addEventListener('change', generate));
  modal.modal.querySelector('[data-generator-regenerate]')?.addEventListener('click', generate);
  modal.modal.querySelector('[data-generator-close]')?.addEventListener('click', () => modal.close());
  modal.modal.querySelector('[data-generator-copy]')?.addEventListener('click', async () => {
    try {
      const copySecret = window.snapx?.clipboard.secret || window.snapx?.clipboard.text;
      await copySecret(current);
      toast('Generated password copied', { type: 'success', detail: 'The clipboard clears in 45 seconds if unchanged.' });
    } catch {
      toast('Could not copy the password', { type: 'error' });
    }
  });
  generate();
}

function openVaultSettings(ctx, api) {
  const modal = openModal({
    title: 'Vault settings',
    subtitle: 'Maintenance actions for this local encrypted vault.',
    size: 'md',
    content: `
      <div class="vault-settings-list">
        <div class="vault-settings-row">
          <span class="vault-settings-icon">${icon('key', 16)}</span>
          <div><b>Change master password</b><small>Re-encrypts the vault with a new key. Existing credentials stay untouched.</small></div>
          <button class="btn btn-secondary btn-sm" data-vault-change-password type="button">Change</button>
        </div>
        <div class="vault-settings-row">
          <span class="vault-settings-icon">${icon('hardDrive', 16)}</span>
          <div><b>Reveal encrypted file</b><small>Opens the vault's folder so you can back up the encrypted <span class="mono">vault.json</span>.</small></div>
          <button class="btn btn-secondary btn-sm" data-vault-reveal-file type="button">Reveal</button>
        </div>
        <div class="vault-settings-row danger">
          <span class="vault-settings-icon">${icon('trash', 16)}</span>
          <div><b>Reset vault</b><small>Permanently deletes every credential. There is no recovery.</small></div>
          <button class="btn btn-danger btn-sm" data-vault-reset-settings type="button">Reset</button>
        </div>
      </div>
      <div class="notice mt-16">${icon('shieldCheck', 14)}<span>SnapX never stores the master password. Auto-lock clears the derived key from memory after 5 minutes idle.</span></div>
    `,
    footer: `<button class="btn btn-secondary" data-vault-settings-close type="button">Close</button>`
  });
  modal.modal.querySelector('[data-vault-settings-close]')?.addEventListener('click', () => modal.close());
  modal.modal.querySelector('[data-vault-reveal-file]')?.addEventListener('click', async () => {
    try {
      const revealed = await api.reveal();
      if (!revealed) toast('There is no vault file yet', { type: 'info' });
    } catch {
      toast('Could not reveal the vault file', { type: 'error' });
    }
  });
  modal.modal.querySelector('[data-vault-change-password]')?.addEventListener('click', () => openChangePassword(api));
  modal.modal.querySelector('[data-vault-reset-settings]')?.addEventListener('click', () => resetVaultFlow(ctx, api));
}

function openChangePassword(api) {
  const modal = openModal({
    title: 'Change master password',
    subtitle: 'The vault is decrypted, re-encrypted with a new key, and written back atomically.',
    size: 'sm',
    content: `
      <form data-change-password class="vault-form" novalidate>
        <div class="field">
          <label class="field-label" for="vault-current-master">Current master password</label>
          <div class="vault-secret-field">
            <input class="input" id="vault-current-master" data-current-master type="password" autocomplete="current-password" spellcheck="false">
            ${revealButton()}
          </div>
        </div>
        <div class="field">
          <label class="field-label" for="vault-next-master">New master password</label>
          <div class="vault-secret-field">
            <input class="input" id="vault-next-master" data-next-master type="password" autocomplete="new-password" spellcheck="false" placeholder="At least 10 characters">
            ${revealButton()}
          </div>
        </div>
        <div class="field">
          <label class="field-label" for="vault-next-master-confirm">Confirm new password</label>
          <div class="vault-secret-field">
            <input class="input" id="vault-next-master-confirm" data-next-master-confirm type="password" autocomplete="new-password" spellcheck="false">
            ${revealButton()}
          </div>
        </div>
        ${strengthMarkup()}
        <div class="notice notice-warm">${icon('alert', 14)}<span>If you forget the new password, the vault cannot be recovered.</span></div>
        <div class="notice notice-error" data-change-error hidden></div>
      </form>
    `,
    footer: `
      <button class="btn btn-secondary" data-change-cancel type="button">Cancel</button>
      <span class="modal-foot-spacer"></span>
      <button class="btn btn-primary" data-change-save type="button">${icon('key', 14)} Re-encrypt vault</button>
    `
  });
  const current = modal.modal.querySelector('[data-current-master]');
  const next = modal.modal.querySelector('[data-next-master]');
  const confirm = modal.modal.querySelector('[data-next-master-confirm]');
  const errorBox = modal.modal.querySelector('[data-change-error]');
  const strength = modal.modal.querySelector('[data-vault-strength]');
  const save = modal.modal.querySelector('[data-change-save]');

  modal.modal.querySelectorAll('[data-toggle-secret]').forEach((button) => {
    button.addEventListener('click', () => {
      const input = button.closest('.vault-secret-field')?.querySelector('input');
      if (!input) return;
      const showing = input.type === 'text';
      input.type = showing ? 'password' : 'text';
      button.innerHTML = icon(showing ? 'eye' : 'eyeOff', 14);
    });
  });
  next.addEventListener('input', () => paintStrength(strength, next.value));
  modal.modal.querySelector('[data-change-cancel]')?.addEventListener('click', () => modal.close());
  save.addEventListener('click', async () => {
    if (!current.value) {
      showInlineError(errorBox, 'Enter your current master password.');
      current.focus();
      return;
    }
    if (next.value.length < 10) {
      showInlineError(errorBox, 'Use at least 10 characters for the new master password.');
      next.focus();
      return;
    }
    if (next.value !== confirm.value) {
      showInlineError(errorBox, 'The new passwords do not match.');
      confirm.focus();
      return;
    }
    showInlineError(errorBox, '');
    setBusy(save, true, 'Re-encrypting…');
    try {
      await api.changePassword(current.value, next.value);
      current.value = '';
      next.value = '';
      confirm.value = '';
      modal.close();
      toast('Master password changed', { type: 'success', detail: 'The vault was re-encrypted with the new key.' });
    } catch (error) {
      setBusy(save, false);
      showInlineError(errorBox, errorText(error, 'Could not change the master password.'));
    }
  });
  setTimeout(() => current.focus(), 80);
}

export async function renderVault(ctx, root) {
  const api = window.snapx?.vault;
  if (!api) {
    root.innerHTML = `
      <div class="page">
        <div class="view-error card">
          <span class="view-error-icon">${icon('lock', 24)}</span>
          <h2>Vault unavailable</h2>
          <p>The secure preload bridge did not load. Restart SnapX Pro and try again.</p>
        </div>
      </div>
    `;
    return;
  }

  let status;
  try {
    status = await api.status();
  } catch (error) {
    root.innerHTML = `
      <div class="page">
        <div class="view-error card">
          <span class="view-error-icon">${icon('alert', 24)}</span>
          <h2>Vault status unavailable</h2>
          <p>${escapeHtml(errorText(error, 'The vault could not be opened.'))}</p>
        </div>
      </div>
    `;
    return;
  }

  if (!status.exists) {
    vaultUi.revealed.clear();
    renderCreate(ctx, root, api, status);
    return;
  }

  if (!status.unlocked) {
    vaultUi.revealed.clear();
    renderUnlock(ctx, root, api, status);
    return;
  }

  let session;
  try {
    session = await api.list();
  } catch (error) {
    vaultUi.revealed.clear();
    if (/unlock/i.test(errorText(error))) {
      renderUnlock(ctx, root, api, await api.status().catch(() => status));
    } else {
      root.innerHTML = `
        <div class="page">
          <div class="view-error card">
            <span class="view-error-icon">${icon('alert', 24)}</span>
            <h2>Could not read the vault</h2>
            <p>${escapeHtml(errorText(error, 'Try locking and unlocking again.'))}</p>
          </div>
        </div>
      `;
    }
    return;
  }

  if (!session?.unlocked) {
    renderUnlock(ctx, root, api, session || status);
    return;
  }

  vaultUi.revealed.clear();
  renderWorkspace(ctx, root, api, session);
}
