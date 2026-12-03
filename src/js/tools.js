import { icon } from './icons.js';
import { escapeHtml, openModal, toast, copyText, setBusy } from './ui.js';

const RECENT_COLORS_KEY = 'snapx.recentColors';

function recentColors() {
  try {
    const raw = JSON.parse(localStorage.getItem(RECENT_COLORS_KEY) || '[]');
    return Array.isArray(raw) ? raw.filter((value) => /^#[0-9a-f]{6}$/i.test(String(value))).slice(0, 10) : [];
  } catch {
    return [];
  }
}

function rememberColor(hex) {
  const value = String(hex || '').toUpperCase();
  if (!/^#[0-9A-F]{6}$/.test(value)) return;
  const next = [value, ...recentColors().filter((entry) => entry !== value)].slice(0, 10);
  try { localStorage.setItem(RECENT_COLORS_KEY, JSON.stringify(next)); } catch { /* ignore */ }
}

function colorRows(color) {
  return `
    <div class="color-value-list">
      <button class="color-value-row" data-copy-color-value="${color.hex}" type="button">
        <span><small>HEX</small><b>${color.hex}</b></span>${icon('copy', 13)}
      </button>
      <button class="color-value-row" data-copy-color-value="rgb(${color.rgb.r}, ${color.rgb.g}, ${color.rgb.b})" type="button">
        <span><small>RGB</small><b>${color.rgb.r}, ${color.rgb.g}, ${color.rgb.b}</b></span>${icon('copy', 13)}
      </button>
      <button class="color-value-row" data-copy-color-value="hsl(${color.hsl.h}, ${color.hsl.s}%, ${color.hsl.l}%)" type="button">
        <span><small>HSL</small><b>${color.hsl.h}°, ${color.hsl.s}%, ${color.hsl.l}%</b></span>${icon('copy', 13)}
      </button>
    </div>
  `;
}

export async function openColorPicker() {
  if (!window.snapx?.tools?.open) {
    toast('The on-screen color picker is only available in the desktop app', { type: 'error' });
    return null;
  }
  let result;
  try {
    result = await window.snapx.tools.open('picker');
  } catch (error) {
    toast(error.message || 'Could not open the color picker', { type: 'error' });
    return null;
  }
  const color = result?.color;
  if (!color) return null;
  rememberColor(color.hex);

  const modal = openModal({
    title: 'Color picked',
    subtitle: 'The HEX value is already on your clipboard.',
    size: 'sm',
    className: 'color-picker-result',
    content: `
      <div class="color-picked">
        <span class="color-picked-swatch" style="background:${escapeHtml(color.hex)}"></span>
        <div><b>${escapeHtml(color.hex)}</b><span>Sampled from ${color.point?.x ?? 0}, ${color.point?.y ?? 0} on your display</span></div>
      </div>
      ${colorRows(color)}
      <div class="recent-color-block">
        <span class="preview-side-label">Recent colors</span>
        <div class="recent-color-row">
          ${recentColors().map((hex) => `<button class="recent-color ${hex === color.hex ? 'active' : ''}" data-recent-color="${hex}" type="button" style="--swatch:${hex}" aria-label="${hex}"></button>`).join('')}
        </div>
      </div>
      <div class="modal-tool-note">${icon('bolt', 11)} Picked locally from the frozen desktop frame. Nothing was uploaded.</div>
    `,
    footer: `
      <button class="btn btn-secondary" data-pick-again type="button">${icon('eyedropper', 14)} Pick another</button>
      <button class="btn btn-primary" data-copy-picked type="button">${icon('copy', 14)} Copy HEX</button>
    `
  });

  modal.modal.querySelector('[data-copy-picked]')?.addEventListener('click', () => copyText(color.hex, `${color.hex} copied`));
  modal.modal.querySelectorAll('[data-copy-color-value]').forEach((button) => {
    button.addEventListener('click', () => copyText(button.dataset.copyColorValue, 'Color value copied'));
  });
  modal.modal.querySelectorAll('[data-recent-color]').forEach((button) => {
    button.addEventListener('click', () => copyText(button.dataset.recentColor, `${button.dataset.recentColor} copied`));
  });
  modal.modal.querySelector('[data-pick-again]')?.addEventListener('click', () => {
    modal.close();
    setTimeout(() => openColorPicker(), 180);
  });
  return color;
}

export async function openScreenRuler() {
  if (!window.snapx?.tools?.open) {
    toast('The screen ruler is only available in the desktop app', { type: 'error' });
    return null;
  }
  let result;
  try {
    result = await window.snapx.tools.open('ruler');
  } catch (error) {
    toast(error.message || 'Could not open the screen ruler', { type: 'error' });
    return null;
  }
  if (!result?.tool) return null;

  const modal = openModal({
    title: 'Measurement captured',
    subtitle: 'The full measurement is already on your clipboard.',
    size: 'sm',
    className: 'measure-result-modal',
    content: `
      <div class="measure-hero">
        <span class="measure-hero-icon">${icon('ruler', 24)}</span>
        <div><b>${result.width} × ${result.height} px</b><span>${result.diagonal} px diagonal · ${Number(result.area || 0).toLocaleString()} px²</span></div>
      </div>
      <div class="measure-grid">
        <span><small>Position</small><b>${result.x}, ${result.y}</b></span>
        <span><small>Display</small><b>${result.displayWidth} × ${result.displayHeight}</b></span>
        <span><small>Width</small><b>${result.width} px</b></span>
        <span><small>Height</small><b>${result.height} px</b></span>
      </div>
      <div class="modal-tool-note">${icon('lock', 11)} Measured on-device at native pixel resolution.</div>
    `,
    footer: `
      <button class="btn btn-secondary" data-measure-again type="button">${icon('ruler', 14)} Measure again</button>
      <button class="btn btn-primary" data-copy-measure type="button">${icon('copy', 14)} Copy measurement</button>
    `
  });

  modal.modal.querySelector('[data-copy-measure]')?.addEventListener('click', () => copyText(result.summary, 'Measurement copied'));
  modal.modal.querySelector('[data-measure-again]')?.addEventListener('click', () => {
    modal.close();
    setTimeout(() => openScreenRuler(), 180);
  });
  return result;
}

function qrTitle(text) {
  const clean = String(text || '').replace(/\s+/g, ' ').trim();
  return clean.length > 60 ? `${clean.slice(0, 57)}…` : clean;
}

export function openQrGenerator(ctx) {
  let current = null;
  let generation = 0;
  let requestTimer = null;

  const modal = openModal({
    title: 'QR generator',
    subtitle: 'Turn any link, text, or Wi-Fi detail into a crisp QR code. Generated locally.',
    size: 'lg',
    className: 'qr-generator-modal',
    content: `
      <div class="qr-layout">
        <div class="qr-controls">
          <label class="field-label" for="qrText">Content</label>
          <textarea id="qrText" class="input qr-text" data-qr-text maxlength="2000" placeholder="https://example.com or any text you want to share…"></textarea>
          <div class="qr-templates">
            <button type="button" data-qr-template="link">${icon('link', 12)} Link</button>
            <button type="button" data-qr-template="wifi">${icon('globe', 12)} Wi-Fi</button>
            <button type="button" data-qr-template="email">${icon('send', 12)} Email</button>
          </div>
          <div class="qr-form-grid">
            <label class="field">
              <span class="field-label">Size</span>
              <select class="select" data-qr-size>
                <option value="360">360 px</option>
                <option value="560" selected>560 px</option>
                <option value="760">760 px</option>
                <option value="1000">1000 px</option>
              </select>
            </label>
            <label class="field">
              <span class="field-label">Error correction</span>
              <select class="select" data-qr-level>
                <option value="L">Low</option>
                <option value="M" selected>Medium</option>
                <option value="Q">Quartile</option>
                <option value="H">High</option>
              </select>
            </label>
          </div>
          <div class="qr-color-row">
            <label class="qr-color-field"><span class="field-label">Foreground</span><input type="color" value="#0B0F18" data-qr-dark></label>
            <label class="qr-color-field"><span class="field-label">Background</span><input type="color" value="#FFFFFF" data-qr-light></label>
          </div>
          <div class="qr-local-note">${icon('shieldCheck', 12)} Codes are generated on this device and never uploaded.</div>
        </div>
        <div class="qr-preview-panel">
          <div class="qr-preview-frame" data-qr-preview>
            <div class="qr-empty" data-qr-empty>
              <span>${icon('qr', 30)}</span>
              <b>Your QR code appears here</b>
              <p>Start typing a link or any text.</p>
            </div>
            <img data-qr-image alt="Generated QR code" hidden>
            <span class="qr-preview-badge" data-qr-badge hidden>${icon('bolt', 10)} Local</span>
          </div>
          <span class="qr-preview-caption" data-qr-caption>PNG · high contrast</span>
        </div>
      </div>
    `,
    footer: `
      <button class="btn btn-ghost" data-qr-download type="button" disabled>${icon('download', 14)} Download</button>
      <button class="btn btn-secondary" data-qr-copy type="button" disabled>${icon('copy', 14)} Copy image</button>
      <button class="btn btn-primary" data-qr-save type="button" disabled>${icon('save', 14)} Save to library</button>
    `
  });

  const textEl = modal.modal.querySelector('[data-qr-text]');
  const imageEl = modal.modal.querySelector('[data-qr-image]');
  const emptyEl = modal.modal.querySelector('[data-qr-empty]');
  const badgeEl = modal.modal.querySelector('[data-qr-badge]');
  const captionEl = modal.modal.querySelector('[data-qr-caption]');
  const copyBtn = modal.modal.querySelector('[data-qr-copy]');
  const saveBtn = modal.modal.querySelector('[data-qr-save]');
  const downloadBtn = modal.modal.querySelector('[data-qr-download]');

  const setButtons = (enabled) => {
    [copyBtn, saveBtn, downloadBtn].forEach((button) => { if (button) button.disabled = !enabled; });
  };

  const generate = async () => {
    const text = textEl.value.trim();
    clearTimeout(requestTimer);
    if (!text) {
      generation += 1;
      current = null;
      imageEl.hidden = true;
      badgeEl.hidden = true;
      emptyEl.hidden = false;
      captionEl.textContent = 'PNG · high contrast';
      setButtons(false);
      return;
    }
    const token = ++generation;
    try {
      const result = await window.snapx.tools.qr({
        text,
        size: Number(modal.modal.querySelector('[data-qr-size]').value) || 560,
        level: modal.modal.querySelector('[data-qr-level]').value,
        dark: modal.modal.querySelector('[data-qr-dark]').value,
        light: modal.modal.querySelector('[data-qr-light]').value
      });
      if (token !== generation) return;
      current = result;
      imageEl.src = result.dataUrl;
      imageEl.hidden = false;
      emptyEl.hidden = true;
      badgeEl.hidden = false;
      captionEl.textContent = `PNG · ${result.size} × ${result.size} px · ${result.level} correction`;
      setButtons(true);
    } catch (error) {
      if (token !== generation) return;
      current = null;
      imageEl.hidden = true;
      emptyEl.hidden = false;
      emptyEl.querySelector('b').textContent = 'That QR code could not be generated';
      emptyEl.querySelector('p').textContent = error.message || 'Try a shorter message.';
      badgeEl.hidden = true;
      captionEl.textContent = 'Adjust the content and try again';
      setButtons(false);
    }
  };

  const schedule = () => {
    clearTimeout(requestTimer);
    requestTimer = setTimeout(generate, 260);
  };

  textEl.addEventListener('input', schedule);
  modal.modal.querySelectorAll('[data-qr-size], [data-qr-level], [data-qr-dark], [data-qr-light]').forEach((input) => {
    input.addEventListener('input', schedule);
    input.addEventListener('change', schedule);
  });

  const templates = {
    link: 'https://github.com/yougyougo017-png/SnapX-Pro',
    wifi: 'WIFI:T:WPA;S:My Network;P:password;;',
    email: 'mailto:hello@example.com?subject=Hello%20from%20SnapX'
  };
  modal.modal.querySelectorAll('[data-qr-template]').forEach((button) => {
    button.addEventListener('click', () => {
      textEl.value = templates[button.dataset.qrTemplate] || '';
      textEl.focus();
      generate();
    });
  });

  copyBtn?.addEventListener('click', async () => {
    if (!current) return;
    setBusy(copyBtn, true, 'Copying…');
    try {
      await window.snapx.clipboard.image(current.dataUrl);
      toast('QR code copied to clipboard', { type: 'success' });
    } catch {
      toast('Could not copy the QR code', { type: 'error' });
    } finally {
      setBusy(copyBtn, false);
      copyBtn.disabled = !current;
    }
  });

  downloadBtn?.addEventListener('click', () => {
    if (!current) return;
    const anchor = document.createElement('a');
    anchor.href = current.dataUrl;
    anchor.download = `snapx-qr-${Date.now()}.png`;
    anchor.click();
    toast('QR code downloaded', { type: 'success' });
  });

  saveBtn?.addEventListener('click', async () => {
    if (!current) return;
    setBusy(saveBtn, true, 'Saving…');
    try {
      const item = await window.snapx.gallery.add({
        dataUrl: current.dataUrl,
        title: `QR · ${qrTitle(current.text)}`,
        width: current.size,
        height: current.size,
        source: 'qr',
        tags: ['qr', 'generated']
      });
      await ctx.refreshGallery({ silent: true });
      toast('QR code saved to your library', { type: 'success', detail: item?.title || '' });
    } catch (error) {
      toast(error.message || 'Could not save the QR code', { type: 'error' });
    } finally {
      setBusy(saveBtn, false);
      saveBtn.disabled = !current;
    }
  });

  setTimeout(() => textEl.focus(), 80);
  return modal;
}
