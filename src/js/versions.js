import { icon } from './icons.js';
import { escapeHtml, openModal, toast, confirmDialog, timeAgo, formatBytes } from './ui.js';

function versionRow(version, active) {
  return `
    <button class="version-row ${active ? 'active' : ''}" data-version-id="${escapeHtml(version.id)}" type="button">
      <span class="version-thumb">
        <img src="${escapeHtml(version.thumbnailUrl || version.url)}" alt="" loading="lazy">
      </span>
      <span class="version-copy">
        <b>${escapeHtml(version.label || 'Saved version')}</b>
        <small>${escapeHtml(version.title || 'Capture')} · ${timeAgo(version.createdAt)}</small>
        <small>${version.width || 0} × ${version.height || 0}${version.bytes ? ` · ${formatBytes(version.bytes)}` : ''}</small>
      </span>
      ${icon('chevronRight', 12)}
    </button>
  `;
}

export async function openVersionHistory(ctx, capture, options = {}) {
  if (!capture || capture.demo) {
    toast('Sample captures do not have version history', { type: 'info' });
    return null;
  }
  if (!window.snapx?.gallery?.versions) {
    toast('Version history is unavailable in this build', { type: 'error' });
    return null;
  }

  let versions = [];
  try {
    versions = await window.snapx.gallery.versions(capture.id);
  } catch (error) {
    toast(error.message || 'Could not load version history', { type: 'error' });
    return null;
  }

  let activeId = versions[0]?.id || null;
  const modal = openModal({
    title: 'Version history',
    subtitle: `${versions.length} saved version${versions.length === 1 ? '' : 's'} · ${capture.title}`,
    size: 'lg',
    className: 'version-modal',
    content: versions.length ? `
      <div class="version-layout">
        <div class="version-list" data-version-list>
          ${versions.map((version) => versionRow(version, version.id === activeId)).join('')}
        </div>
        <div class="version-preview">
          <div class="version-preview-stage">
            <img data-version-image src="${escapeHtml(versions[0]?.url || '')}" alt="Selected version preview">
            <span class="version-preview-tag" data-version-tag>${escapeHtml(versions[0]?.label || 'Latest saved version')}</span>
          </div>
          <div class="version-preview-meta" data-version-meta></div>
          <div class="version-preview-actions">
            <button class="btn btn-secondary" data-version-reveal type="button">${icon('folderOpen', 14)} Reveal file</button>
            <button class="btn btn-primary" data-version-restore type="button">${icon('history', 14)} Restore this version</button>
          </div>
          <div class="modal-tool-note">${icon('info', 11)} Restoring archives the current image first, so you can always switch back.</div>
        </div>
      </div>
    ` : `
      <div class="version-empty">
        <span class="version-empty-icon">${icon('history', 28)}</span>
        <h3>No saved versions yet</h3>
        <p>Open this capture in the editor and choose <b>Update</b>. SnapX archives the previous image before applying your edit.</p>
        <button class="btn btn-primary" data-version-open-editor type="button">${icon('editor', 14)} Open in editor</button>
      </div>
    `
  });

  const listEl = modal.modal.querySelector('[data-version-list]');
  const imageEl = modal.modal.querySelector('[data-version-image]');
  const tagEl = modal.modal.querySelector('[data-version-tag]');
  const metaEl = modal.modal.querySelector('[data-version-meta]');
  const restoreBtn = modal.modal.querySelector('[data-version-restore]');
  const revealBtn = modal.modal.querySelector('[data-version-reveal]');

  const paintActive = () => {
    const active = versions.find((version) => version.id === activeId);
    if (!active) return;
    if (imageEl) imageEl.src = active.url;
    if (tagEl) tagEl.textContent = active.label || 'Saved version';
    if (metaEl) {
      metaEl.innerHTML = `
        <span><small>Saved</small><b>${timeAgo(active.createdAt)}</b></span>
        <span><small>Dimensions</small><b>${active.width || 0} × ${active.height || 0}</b></span>
        <span><small>Size</small><b>${active.bytes ? formatBytes(active.bytes) : '—'}</b></span>
        <span><small>Title</small><b>${escapeHtml(active.title || 'Capture')}</b></span>
      `;
    }
    listEl?.querySelectorAll('[data-version-id]').forEach((button) => {
      button.classList.toggle('active', button.dataset.versionId === activeId);
    });
  };

  listEl?.querySelectorAll('[data-version-id]').forEach((button) => {
    button.addEventListener('click', () => {
      activeId = button.dataset.versionId;
      paintActive();
    });
  });

  restoreBtn?.addEventListener('click', async () => {
    const active = versions.find((version) => version.id === activeId);
    if (!active) return;
    const yes = await confirmDialog({
      title: 'Restore this version?',
      message: `SnapX will archive the current image, then bring back “${active.label || 'this version'}” from ${timeAgo(active.createdAt)}.`,
      confirmLabel: 'Restore version'
    });
    if (!yes) return;
    try {
      const updated = await window.snapx.gallery.restoreVersion(capture.id, active.id);
      await ctx.refreshGallery({ silent: true });
      modal.close();
      toast('Version restored', { type: 'success', detail: 'The previous image is still available in history.' });
      options.onRestored?.(updated);
      if (!options.skipRerender) ctx.rerenderCurrent?.();
    } catch (error) {
      toast(error.message || 'Could not restore version', { type: 'error' });
    }
  });

  revealBtn?.addEventListener('click', async () => {
    const active = versions.find((version) => version.id === activeId);
    if (!active) return;
    try {
      await window.snapx.gallery.revealVersion(capture.id, active.id);
    } catch {
      toast('Could not reveal that version file', { type: 'error' });
    }
  });

  modal.modal.querySelector('[data-version-open-editor]')?.addEventListener('click', () => {
    modal.close();
    ctx.openEditor(capture);
  });

  if (versions.length) paintActive();
  return modal;
}
