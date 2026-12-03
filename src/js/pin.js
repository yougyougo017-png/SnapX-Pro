import { icon } from './icons.js';

const params = new URLSearchParams(window.location.search);
const source = params.get('src') || '';
const kind = params.get('kind') === 'sample' ? 'sample' : 'capture';
const title = params.get('title') || 'Pinned capture';

const image = document.querySelector('#pinImage');
const copyButton = document.querySelector('#pinCopy');
const saveButton = document.querySelector('#pinSave');
const closeButton = document.querySelector('#pinClose');
const badge = document.querySelector('#pinBadge');
const status = document.querySelector('#pinStatus');

image.src = source;
image.alt = title;
document.title = `${title} · SnapX Pro`;
badge.textContent = kind === 'sample' ? 'Sample · pinned' : 'SnapX Pro · pinned';

copyButton.innerHTML = `${icon('copy', 13)}<span>Copy</span>`;
saveButton.innerHTML = `${icon('download', 13)}<span>Save</span>`;
closeButton.innerHTML = `${icon('x', 13)}<span>Close</span>`;

let flashTimer = null;
function flash(message) {
  status.textContent = message;
  status.classList.add('show');
  clearTimeout(flashTimer);
  flashTimer = setTimeout(() => status.classList.remove('show'), 1800);
}

if (kind === 'sample') {
  copyButton.hidden = true;
  saveButton.hidden = true;
}

const bridge = window.snapxPin;
if (!bridge) {
  copyButton.hidden = true;
  saveButton.hidden = true;
  closeButton.addEventListener('click', () => window.close());
}

copyButton.addEventListener('click', async () => {
  if (!bridge) return;
  try {
    const copied = await bridge.copy();
    flash(copied ? 'Copied to clipboard' : 'Could not copy this image');
  } catch {
    flash('Could not copy this image');
  }
});

saveButton.addEventListener('click', async () => {
  if (!bridge) return;
  try {
    const saved = await bridge.save();
    if (saved) flash('Saved to disk');
  } catch {
    flash('Could not save this image');
  }
});

closeButton.addEventListener('click', () => {
  if (bridge) bridge.close();
  else window.close();
});

image.addEventListener('error', () => {
  flash('Could not load the pinned capture');
});

window.addEventListener('keydown', (event) => {
  if (event.key === 'Escape') {
    event.preventDefault();
    closeButton.click();
    return;
  }
  if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'c' && kind === 'capture') {
    event.preventDefault();
    copyButton.click();
  } else if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 's' && kind === 'capture') {
    event.preventDefault();
    saveButton.click();
  }
});
