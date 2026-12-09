import { icon } from '../icons.js';
import {
  escapeHtml,
  errorText,
  formatBytes,
  timeAgo,
  toast,
  openModal,
  confirmDialog,
  setBusy
} from '../ui.js';
import { state } from '../state.js';

const KIND_META = {
  folder: { label: 'Folder', icon: 'folder' },
  image: { label: 'Image', icon: 'image' },
  video: { label: 'Video', icon: 'video' },
  audio: { label: 'Audio', icon: 'audioWave' },
  code: { label: 'Code', icon: 'fileCode' },
  document: { label: 'Document', icon: 'file' },
  archive: { label: 'Archive', icon: 'archive' },
  file: { label: 'File', icon: 'file' }
};

const filesUi = {
  view: 'list',
  sort: 'name',
  search: ''
};

function kindMeta(entry) {
  return KIND_META[entry?.kind] || KIND_META.file;
}

function kindLabel(entry) {
  if (!entry) return 'File';
  if (entry.isDirectory) return 'Folder';
  const extension = String(entry.extension || '').toUpperCase();
  const meta = kindMeta(entry);
  if (entry.kind === 'file') return extension || 'File';
  return extension ? `${extension} ${meta.label.toLowerCase()}` : meta.label;
}

function fileIcon(entry) {
  if (entry?.restricted) return 'lock';
  if (entry?.isDirectory) return 'folder';
  return kindMeta(entry).icon;
}

function previewUrl(rootId, relativePath) {
  const pathPart = String(relativePath || '')
    .split('/')
    .filter(Boolean)
    .map((segment) => encodeURIComponent(segment))
    .join('/');
  return `snapx://fs/${encodeURIComponent(rootId)}/${pathPart}`;
}

function isPreviewable(entry) {
  return !entry?.isDirectory && !entry?.restricted && ['image', 'video', 'audio'].includes(entry.kind);
}

function absolutePath(root, relativePath = '') {
  const separator = (state.info?.platform || window.snapx?.platform) === 'win32' ? '\\' : '/';
  const base = String(root?.path || '').replace(/[\\/]+$/, '');
  const tail = String(relativePath || '').split('/').filter(Boolean).join(separator);
  if (!tail) return base || root?.path || '';
  return `${base}${separator}${tail}`;
}

function thumbMarkup(entry, rootId, size = 18) {
  if (entry.kind === 'image' && !entry.restricted) {
    return `<img src="${escapeHtml(previewUrl(rootId, entry.relative))}" alt="" loading="lazy" decoding="async">`;
  }
  return icon(fileIcon(entry), size);
}

function sortedAndFiltered(entries) {
  const query = filesUi.search.trim().toLowerCase();
  return entries
    .filter((entry) => !query || entry.name.toLowerCase().includes(query))
    .slice()
    .sort((left, right) => {
      if (left.isDirectory !== right.isDirectory) return left.isDirectory ? -1 : 1;
      if (filesUi.sort === 'modified') {
        return String(right.mtime || '').localeCompare(String(left.mtime || ''))
          || left.name.localeCompare(right.name, undefined, { numeric: true, sensitivity: 'base' });
      }
      if (filesUi.sort === 'size') {
        return (Number(right.size) || 0) - (Number(left.size) || 0)
          || left.name.localeCompare(right.name, undefined, { numeric: true, sensitivity: 'base' });
      }
      if (filesUi.sort === 'type') {
        return kindLabel(left).localeCompare(kindLabel(right), undefined, { sensitivity: 'base' })
          || left.name.localeCompare(right.name, undefined, { numeric: true, sensitivity: 'base' });
      }
      return left.name.localeCompare(right.name, undefined, { numeric: true, sensitivity: 'base' });
    });
}

function rootMarkup(root, activeRootId) {
  return `
    <div class="files-root-row">
      <button class="files-root ${root.id === activeRootId ? 'active' : ''}" data-files-root="${escapeHtml(root.id)}" type="button">
        <span class="files-root-icon">${icon(root.icon || 'folder', 16)}</span>
        <span class="files-root-copy"><b>${escapeHtml(root.name)}</b><small>${escapeHtml(root.path)}</small></span>
      </button>
      ${root.removable ? `<button class="files-root-forget" data-files-forget="${escapeHtml(root.id)}" type="button" title="Remove from sidebar">${icon('x', 11)}</button>` : ''}
    </div>
  `;
}

function sidebarMarkup(roots, activeRootId) {
  const groups = [
    { id: 'snapx', label: 'SnapX folders', items: roots.filter((root) => root.group === 'snapx') },
    { id: 'system', label: 'This computer', items: roots.filter((root) => root.group === 'system') },
    { id: 'picked', label: 'Picked folders', items: roots.filter((root) => root.group === 'picked') }
  ];
  return `
    <aside class="files-side card">
      <div class="files-side-head">
        <span class="files-side-icon">${icon('files', 18)}</span>
        <div><b>File manager</b><small>${roots.length} location${roots.length === 1 ? '' : 's'}</small></div>
      </div>
      ${groups.map((group) => (group.items.length ? `
        <div class="files-nav-group">
          <div class="files-nav-label">${group.label}</div>
          ${group.items.map((root) => rootMarkup(root, activeRootId)).join('')}
        </div>
      ` : group.id === 'picked' ? `
        <div class="files-nav-group">
          <div class="files-nav-label">Picked folders</div>
          <p class="files-nav-empty">Use <b>Choose folder</b> to add any local folder to this sidebar.</p>
        </div>
      ` : '')).join('')}
      <button class="files-choose-folder" data-files-pick type="button">${icon('folderPlus', 14)} Choose a folder…</button>
      <div class="files-side-note">
        ${icon('shieldCheck', 14)}
        <div><b>Local files, guarded</b><small>Paths are validated before every read or write. Deletes go to the system Recycle Bin or Trash.</small></div>
      </div>
    </aside>
  `;
}

function breadcrumbMarkup(directory, root) {
  const segments = String(directory.path || '').split('/').filter(Boolean);
  return `
    <div class="files-breadcrumb">
      <button class="files-crumb ${segments.length ? '' : 'active'}" data-files-crumb="-1" type="button" title="${escapeHtml(root.path)}">${icon(root.icon || 'folder', 13)} ${escapeHtml(root.name)}</button>
      ${segments.map((segment, index) => `
        <span class="files-crumb-sep">${icon('chevronRight', 9)}</span>
        <button class="files-crumb ${index === segments.length - 1 ? 'active' : ''}" data-files-crumb="${index}" type="button">${escapeHtml(segment)}</button>
      `).join('')}
    </div>
  `;
}

function listMarkup(entries, rootId, directory) {
  if (!entries.length) return emptyMarkup(directory);
  return `
    <div class="files-list">
      <div class="files-list-head">
        <span>Name</span><span>Type</span><span>Size</span><span>Modified</span><span></span>
      </div>
      ${entries.map((entry, index) => `
        <div class="files-row ${entry.isDirectory ? 'is-folder' : ''} ${entry.hidden ? 'is-hidden' : ''} ${entry.restricted ? 'is-restricted' : ''}" data-file-index="${index}" title="${escapeHtml(entry.name)}">
          <button class="files-row-name" data-file-action="open" type="button">
            <span class="files-thumb">${thumbMarkup(entry, rootId, 18)}</span>
            <span class="files-row-copy">
              <b>${escapeHtml(entry.name)}</b>
              <small>${entry.restricted ? 'Restricted shortcut' : entry.isDirectory ? 'Folder' : escapeHtml(absolutePath({ path: '' }, entry.relative).replace(/^[\\/]/, ''))}</small>
            </span>
          </button>
          <span class="files-row-type">${escapeHtml(kindLabel(entry))}</span>
          <span class="files-row-size">${entry.isDirectory ? '—' : escapeHtml(formatBytes(entry.size))}</span>
          <span class="files-row-time">${entry.mtime ? escapeHtml(timeAgo(entry.mtime)) : '—'}</span>
          <div class="files-row-actions">
            <button class="icon-btn sm" data-file-action="open" type="button" title="${entry.isDirectory ? 'Open folder' : isPreviewable(entry) ? 'Preview' : 'Open'}">${icon(entry.isDirectory ? 'folderOpen' : isPreviewable(entry) ? 'eye' : 'external', 12)}</button>
            <button class="icon-btn sm" data-file-action="reveal" type="button" title="Show in ${state.info?.platform === 'darwin' ? 'Finder' : 'Explorer'}">${icon('external', 12)}</button>
            <button class="icon-btn sm" data-file-action="rename" type="button" title="Rename">${icon('editor', 12)}</button>
            <button class="icon-btn sm danger-hover" data-file-action="trash" type="button" title="Move to ${state.info?.platform === 'darwin' ? 'Trash' : 'Recycle Bin'}">${icon('trash', 12)}</button>
          </div>
        </div>
      `).join('')}
    </div>
  `;
}

function gridMarkup(entries, rootId, directory) {
  if (!entries.length) return emptyMarkup(directory);
  return `
    <div class="files-grid">
      ${entries.map((entry, index) => `
        <article class="files-card ${entry.isDirectory ? 'is-folder' : ''} ${entry.hidden ? 'is-hidden' : ''} ${entry.restricted ? 'is-restricted' : ''}" data-file-index="${index}" title="${escapeHtml(entry.name)}">
          <button class="files-card-preview" data-file-action="open" type="button">
            ${entry.kind === 'image' && !entry.restricted
              ? `<img src="${escapeHtml(previewUrl(rootId, entry.relative))}" alt="" loading="lazy" decoding="async">`
              : `<span class="files-card-icon">${icon(fileIcon(entry), entry.isDirectory ? 34 : 30)}</span>`}
            <span class="files-card-badge">${escapeHtml(kindLabel(entry))}</span>
          </button>
          <div class="files-card-copy">
            <b>${escapeHtml(entry.name)}</b>
            <span>${entry.isDirectory ? 'Folder' : escapeHtml(formatBytes(entry.size))} ${entry.mtime ? `· ${escapeHtml(timeAgo(entry.mtime))}` : ''}</span>
          </div>
          <div class="files-card-actions">
            <button class="icon-btn sm" data-file-action="reveal" type="button" title="Show in ${state.info?.platform === 'darwin' ? 'Finder' : 'Explorer'}">${icon('external', 12)}</button>
            <button class="icon-btn sm" data-file-action="rename" type="button" title="Rename">${icon('editor', 12)}</button>
            <button class="icon-btn sm danger-hover" data-file-action="trash" type="button" title="Move to ${state.info?.platform === 'darwin' ? 'Trash' : 'Recycle Bin'}">${icon('trash', 12)}</button>
          </div>
        </article>
      `).join('')}
    </div>
  `;
}

function emptyMarkup(directory) {
  const searching = Boolean(filesUi.search.trim());
  return `
    <div class="files-empty">
      <span class="files-empty-icon">${icon(searching ? 'search' : directory.path ? 'folderOpen' : 'folder', 28)}</span>
      <b>${searching ? 'No files match your search' : 'This folder is empty'}</b>
      <p>${searching ? 'Clear the search to see everything in this folder.' : 'New folders and files from other apps appear here after a refresh.'}</p>
      <div class="files-empty-actions">
        ${searching ? `<button class="btn btn-secondary btn-sm" data-files-clear-search type="button">${icon('x', 12)} Clear search</button>` : ''}
        <button class="btn btn-secondary btn-sm" data-files-new-folder type="button">${icon('folderPlus', 12)} New folder</button>
        <button class="btn btn-secondary btn-sm" data-files-refresh type="button">${icon('rotate', 12)} Refresh</button>
      </div>
    </div>
  `;
}

function renderShell(root, roots, directory, statusLabel) {
  const rootPath = absolutePath(directory.root, directory.path);
  root.innerHTML = `
    <div class="page files-page">
      <div class="page-head">
        <div class="page-head-copy">
          <div class="eyebrow"><span class="eyebrow-dot"></span>File manager<span class="line"></span>Local file system</div>
          <h1 class="page-title">Every file, <span class="grad">exactly where it belongs.</span></h1>
          <p class="page-sub">Browse your SnapX library and recordings, jump into Pictures, Videos, Downloads, or choose any folder. Rename, preview, and clean up without leaving the app.</p>
        </div>
        <div class="page-actions">
          ${statusLabel}
          <button class="btn btn-secondary" data-files-open-folder type="button">${icon('folderOpen', 14)} Open folder</button>
          <button class="btn btn-secondary" data-files-new-folder type="button">${icon('folderPlus', 14)} New folder</button>
          <button class="btn btn-primary" data-files-pick type="button">${icon('plus', 14)} Choose folder</button>
          <button class="icon-btn lg" data-files-refresh type="button" title="Refresh">${icon('rotate', 16)}</button>
        </div>
      </div>

      <div class="files-layout">
        ${sidebarMarkup(roots, directory.root.id)}
        <section class="files-main card">
          <div class="files-toolbar">
            <button class="icon-btn lg" data-files-up type="button" title="Go up" ${directory.path ? '' : 'disabled'}>${icon('arrowUp', 16)}</button>
            ${breadcrumbMarkup(directory, directory.root)}
            <label class="search-input files-search">${icon('search', 13)}<input type="search" data-files-search placeholder="Filter this folder…" value="${escapeHtml(filesUi.search)}" autocomplete="off" spellcheck="false"></label>
            <select class="select files-sort" data-files-sort aria-label="Sort files">
              <option value="name" ${filesUi.sort === 'name' ? 'selected' : ''}>Name</option>
              <option value="modified" ${filesUi.sort === 'modified' ? 'selected' : ''}>Modified</option>
              <option value="size" ${filesUi.sort === 'size' ? 'selected' : ''}>Size</option>
              <option value="type" ${filesUi.sort === 'type' ? 'selected' : ''}>Type</option>
            </select>
            <div class="files-view-toggle" role="group" aria-label="View style">
              <button class="${filesUi.view === 'list' ? 'active' : ''}" data-files-view="list" type="button" title="List view">${icon('list', 14)}</button>
              <button class="${filesUi.view === 'grid' ? 'active' : ''}" data-files-view="grid" type="button" title="Grid view">${icon('grid', 14)}</button>
            </div>
          </div>
          <div class="files-summary">
            <span class="files-summary-path" title="${escapeHtml(rootPath)}">${icon('hardDrive', 11)} ${escapeHtml(rootPath)}</span>
            <span data-files-summary>${directory.entries.length} items · ${escapeHtml(formatBytes(directory.totalSize))}</span>
          </div>
          <div class="files-content" data-files-content></div>
          <div class="files-footer">
            <span>${icon('shieldCheck', 10)} Path-validated local access</span>
            <span>${directory.truncated ? 'Showing first 5,000 entries' : `${directory.total} entr${directory.total === 1 ? 'y' : 'ies'}`}</span>
          </div>
        </section>
      </div>
    </div>
  `;
}

export async function renderFiles(ctx, root, params = {}) {
  const api = window.snapx?.files;
  if (!api) {
    root.innerHTML = `
      <div class="page">
        <div class="view-error card">
          <span class="view-error-icon">${icon('folder', 24)}</span>
          <h2>File manager unavailable</h2>
          <p>The secure preload bridge did not load. Restart SnapX Pro and try again.</p>
        </div>
      </div>
    `;
    return;
  }

  root.innerHTML = `
    <div class="page files-page">
      <div class="files-loading card"><span class="spinner"></span><b>Reading folders…</b></div>
    </div>
  `;

  let roots = [];
  let directory = null;
  try {
    roots = await api.roots();
  } catch (error) {
    root.innerHTML = `
      <div class="page">
        <div class="view-error card">
          <span class="view-error-icon">${icon('alert', 24)}</span>
          <h2>Could not list folders</h2>
          <p>${escapeHtml(errorText(error, 'Try restarting SnapX Pro.'))}</p>
        </div>
      </div>
    `;
    return;
  }

  const requestedRoot = params.root && roots.some((entry) => entry.id === params.root)
    ? params.root
    : roots[0]?.id;
  let rootId = requestedRoot || 'library';
  let relativePath = typeof params.path === 'string' ? params.path : '';

  const load = async (nextRoot, nextPath) => api.list(nextRoot, nextPath);
  try {
    directory = await load(rootId, relativePath);
  } catch (error) {
    toast(errorText(error, 'That folder could not be opened'), { type: 'error' });
    rootId = roots[0]?.id || 'library';
    relativePath = '';
    try {
      directory = await load(rootId, relativePath);
    } catch (fallbackError) {
      root.innerHTML = `
        <div class="page">
          <div class="view-error card">
            <span class="view-error-icon">${icon('folder', 24)}</span>
            <h2>No folder available</h2>
            <p>${escapeHtml(fallbackError.message || 'Choose a folder to begin.')}</p>
            <button class="btn btn-primary" data-files-pick type="button">Choose folder</button>
          </div>
        </div>
      `;
      root.querySelector('[data-files-pick]')?.addEventListener('click', async () => {
        const picked = await api.pick().catch(() => null);
        if (picked) ctx.navigate('files', { root: picked.id, path: '' }, { replace: true });
      });
      return;
    }
  }

  const platformLabel = (state.info?.platform || window.snapx?.platform) === 'darwin' ? 'Finder' : 'Explorer';
  const statusLabel = `<span class="pill green">${icon('shieldCheck', 11)} Read &amp; write locally</span>`;
  renderShell(root, roots, directory, statusLabel);

  const content = root.querySelector('[data-files-content]');
  const summary = root.querySelector('[data-files-summary]');
  const searchInput = root.querySelector('[data-files-search]');
  const sortSelect = root.querySelector('[data-files-sort]');
  let renderedEntries = [];

  const paintContent = () => {
    renderedEntries = sortedAndFiltered(directory.entries);
    content.innerHTML = filesUi.view === 'grid'
      ? gridMarkup(renderedEntries, directory.root.id, directory)
      : listMarkup(renderedEntries, directory.root.id, directory);
    if (summary) {
      const visibleSize = renderedEntries.reduce((sum, entry) => sum + (entry.isDirectory ? 0 : Number(entry.size) || 0), 0);
      summary.textContent = `${renderedEntries.length} of ${directory.entries.length} items · ${formatBytes(visibleSize)}`;
    }
  };

  const reload = (options = {}) => {
    const nextPath = options.path ?? directory.path;
    if (options.clearSearch) filesUi.search = '';
    ctx.navigate('files', { root: directory.root.id, path: nextPath }, { replace: true });
  };

  const openFolder = (nextPath) => {
    filesUi.search = '';
    ctx.navigate('files', { root: directory.root.id, path: nextPath }, { replace: true });
  };

  const openEntry = async (entry) => {
    if (!entry) return;
    if (entry.restricted) {
      toast('That shortcut points outside the selected folder', { type: 'error' });
      return;
    }
    if (entry.isDirectory) {
      openFolder(entry.relative);
      return;
    }
    if (isPreviewable(entry)) {
      openPreview(entry);
      return;
    }
    try {
      await api.open(directory.root.id, entry.relative);
    } catch (error) {
      toast(errorText(error, 'Could not open that file'), { type: 'error' });
    }
  };

  const revealEntry = async (entry) => {
    try {
      await api.reveal(directory.root.id, entry.relative);
    } catch (error) {
      toast(errorText(error, 'Could not reveal that file'), { type: 'error' });
    }
  };

  const renameEntry = (entry) => {
    openRename(entry);
  };

  const trashEntry = async (entry) => {
    const confirmed = await confirmDialog({
      title: `Move “${entry.name}” to ${platformLabel === 'Finder' ? 'Trash' : 'the Recycle Bin'}?`,
      message: entry.isDirectory
        ? 'The folder and everything inside it will be moved. You can restore it from the system trash.'
        : 'The file will be moved, not permanently erased, so you can restore it from the system trash.',
      confirmLabel: entry.isDirectory ? 'Move folder' : 'Move to trash',
      danger: true
    });
    if (!confirmed) return;
    try {
      await api.trash(directory.root.id, entry.relative);
      toast(`${entry.isDirectory ? 'Folder' : 'File'} moved to ${platformLabel === 'Finder' ? 'Trash' : 'the Recycle Bin'}`, { type: 'success' });
      if (directory.root.kind === 'snapx') ctx.refreshGallery?.({ silent: true }).catch(() => {});
      reload();
    } catch (error) {
      toast(errorText(error, 'Could not move that item to the trash'), { type: 'error' });
    }
  };

  const openPreview = (entry) => {
    const source = previewUrl(directory.root.id, entry.relative);
    let media = '';
    if (entry.kind === 'image') {
      media = `<img class="file-preview-media" src="${escapeHtml(source)}" alt="${escapeHtml(entry.name)}">`;
    } else if (entry.kind === 'video') {
      media = `<video class="file-preview-media" src="${escapeHtml(source)}" controls autoplay playsinline></video>`;
    } else if (entry.kind === 'audio') {
      media = `<div class="file-preview-audio"><span class="files-card-icon">${icon('audioWave', 42)}</span><audio src="${escapeHtml(source)}" controls autoplay></audio></div>`;
    }
    const modal = openModal({
      title: entry.name,
      subtitle: `${kindLabel(entry)} · ${formatBytes(entry.size)}${entry.mtime ? ` · ${timeAgo(entry.mtime)}` : ''}`,
      size: 'xl',
      className: 'file-preview-modal',
      content: `<div class="file-preview-stage">${media}</div>`,
      footer: `
        <button class="btn btn-secondary" data-file-preview-reveal type="button">${icon('external', 14)} Show in ${platformLabel}</button>
        <button class="btn btn-secondary" data-file-preview-open type="button">${icon('file', 14)} Open with default app</button>
        <span class="modal-foot-spacer"></span>
        <button class="btn btn-primary" data-file-preview-close type="button">Close</button>
      `
    });
    modal.modal.querySelector('[data-file-preview-close]')?.addEventListener('click', () => modal.close());
    modal.modal.querySelector('[data-file-preview-reveal]')?.addEventListener('click', () => revealEntry(entry));
    modal.modal.querySelector('[data-file-preview-open]')?.addEventListener('click', async () => {
      try {
        await api.open(directory.root.id, entry.relative);
      } catch (error) {
        toast(errorText(error, 'Could not open that file'), { type: 'error' });
      }
    });
  };

  const openRename = (entry) => {
    const modal = openModal({
      title: `Rename ${entry.isDirectory ? 'folder' : 'file'}`,
      subtitle: 'The name must be valid on this system. The extension is part of the name.',
      size: 'sm',
      content: `
        <form data-file-rename class="files-rename-form" novalidate>
          <div class="field">
            <label class="field-label" for="files-rename-input">New name</label>
            <input class="input" id="files-rename-input" data-rename-input value="${escapeHtml(entry.name)}" maxlength="255" autocomplete="off" spellcheck="false">
          </div>
          <div class="notice notice-error" data-rename-error hidden></div>
        </form>
      `,
      footer: `
        <button class="btn btn-secondary" data-rename-cancel type="button">Cancel</button>
        <span class="modal-foot-spacer"></span>
        <button class="btn btn-primary" data-rename-save type="button">${icon('check', 14)} Rename</button>
      `
    });
    const input = modal.modal.querySelector('[data-rename-input]');
    const errorBox = modal.modal.querySelector('[data-rename-error]');
    const save = modal.modal.querySelector('[data-rename-save]');
    const showError = (message) => {
      errorBox.hidden = !message;
      errorBox.innerHTML = message ? `${icon('alert', 13)}<span>${escapeHtml(message)}</span>` : '';
    };
    const submit = async () => {
      const nextName = input.value.trim();
      if (!nextName) {
        showError('Enter a new name.');
        input.focus();
        return;
      }
      if (nextName === entry.name) {
        modal.close();
        return;
      }
      showError('');
      setBusy(save, true, 'Renaming…');
      try {
        await api.rename(directory.root.id, entry.relative, nextName);
        modal.close();
        toast('Renamed', { type: 'success' });
        if (directory.root.kind === 'snapx') ctx.refreshGallery?.({ silent: true }).catch(() => {});
        reload();
      } catch (error) {
        setBusy(save, false);
        showError(errorText(error, 'Could not rename that item.'));
      }
    };
    modal.modal.querySelector('[data-rename-cancel]')?.addEventListener('click', () => modal.close());
    save.addEventListener('click', submit);
    modal.modal.querySelector('form')?.addEventListener('submit', (event) => {
      event.preventDefault();
      submit();
    });
    setTimeout(() => {
      input.focus();
      const dot = entry.isDirectory ? -1 : input.value.lastIndexOf('.');
      if (dot > 0) input.setSelectionRange(0, dot);
      else input.select();
    }, 80);
  };

  const openNewFolder = () => {
    const modal = openModal({
      title: 'New folder',
      subtitle: `Create a folder inside ${directory.path || directory.root.name}.`,
      size: 'sm',
      content: `
        <form data-new-folder class="files-rename-form" novalidate>
          <div class="field">
            <label class="field-label" for="files-folder-input">Folder name</label>
            <input class="input" id="files-folder-input" data-folder-input placeholder="New folder" maxlength="255" autocomplete="off" spellcheck="false">
          </div>
          <div class="notice notice-error" data-folder-error hidden></div>
        </form>
      `,
      footer: `
        <button class="btn btn-secondary" data-folder-cancel type="button">Cancel</button>
        <span class="modal-foot-spacer"></span>
        <button class="btn btn-primary" data-folder-save type="button">${icon('folderPlus', 14)} Create folder</button>
      `
    });
    const input = modal.modal.querySelector('[data-folder-input]');
    const errorBox = modal.modal.querySelector('[data-folder-error]');
    const save = modal.modal.querySelector('[data-folder-save]');
    const showError = (message) => {
      errorBox.hidden = !message;
      errorBox.innerHTML = message ? `${icon('alert', 13)}<span>${escapeHtml(message)}</span>` : '';
    };
    const submit = async () => {
      const name = input.value.trim();
      if (!name) {
        showError('Enter a folder name.');
        input.focus();
        return;
      }
      setBusy(save, true, 'Creating…');
      try {
        await api.mkdir(directory.root.id, directory.path, name);
        modal.close();
        toast('Folder created', { type: 'success' });
        reload();
      } catch (error) {
        setBusy(save, false);
        showError(errorText(error, 'Could not create the folder.'));
      }
    };
    modal.modal.querySelector('[data-folder-cancel]')?.addEventListener('click', () => modal.close());
    save.addEventListener('click', submit);
    modal.modal.querySelector('form')?.addEventListener('submit', (event) => {
      event.preventDefault();
      submit();
    });
    setTimeout(() => input.focus(), 80);
  };

  content.addEventListener('click', (event) => {
    const actionButton = event.target.closest('[data-file-action]');
    if (actionButton) {
      const row = actionButton.closest('[data-file-index]');
      const entry = renderedEntries[Number(row?.dataset.fileIndex)];
      if (!entry) return;
      const action = actionButton.dataset.fileAction;
      if (action === 'open') openEntry(entry);
      else if (action === 'reveal') revealEntry(entry);
      else if (action === 'rename') renameEntry(entry);
      else if (action === 'trash') trashEntry(entry);
      return;
    }
    if (event.target.closest('[data-files-clear-search]')) {
      filesUi.search = '';
      if (searchInput) searchInput.value = '';
      paintContent();
      return;
    }
    if (event.target.closest('[data-files-new-folder]')) openNewFolder();
    if (event.target.closest('[data-files-refresh]')) reload();
  });

  content.addEventListener('dblclick', (event) => {
    if (event.target.closest('button')) return;
    const row = event.target.closest('[data-file-index]');
    const entry = renderedEntries[Number(row?.dataset.fileIndex)];
    if (entry) openEntry(entry);
  });

  searchInput?.addEventListener('input', () => {
    filesUi.search = searchInput.value;
    paintContent();
  });
  sortSelect?.addEventListener('change', () => {
    filesUi.sort = sortSelect.value;
    paintContent();
  });
  root.querySelectorAll('[data-files-view]').forEach((button) => {
    button.addEventListener('click', () => {
      filesUi.view = button.dataset.filesView;
      root.querySelectorAll('[data-files-view]').forEach((item) => item.classList.toggle('active', item === button));
      paintContent();
    });
  });

  root.querySelectorAll('[data-files-root]').forEach((button) => {
    button.addEventListener('click', () => {
      filesUi.search = '';
      ctx.navigate('files', { root: button.dataset.filesRoot, path: '' }, { replace: true });
    });
  });

  root.querySelectorAll('[data-files-forget]').forEach((button) => {
    button.addEventListener('click', async (event) => {
      event.stopPropagation();
      const id = button.dataset.filesForget;
      try {
        await api.forget(id);
        toast('Folder removed from the sidebar', { type: 'info' });
        if (id === directory.root.id) ctx.navigate('files', { root: roots[0]?.id || 'library', path: '' }, { replace: true });
        else ctx.navigate('files', { root: directory.root.id, path: directory.path }, { replace: true });
      } catch (error) {
        toast(errorText(error, 'Could not remove that folder'), { type: 'error' });
      }
    });
  });

  root.querySelectorAll('[data-files-crumb]').forEach((button) => {
    button.addEventListener('click', () => {
      const index = Number(button.dataset.filesCrumb);
      const segments = String(directory.path || '').split('/').filter(Boolean);
      const nextPath = index < 0 ? '' : segments.slice(0, index + 1).join('/');
      openFolder(nextPath);
    });
  });

  root.querySelector('[data-files-up]')?.addEventListener('click', () => openFolder(directory.parent));
  root.querySelector('[data-files-refresh]')?.addEventListener('click', () => reload());
  root.querySelectorAll('[data-files-pick]').forEach((button) => {
    button.addEventListener('click', async () => {
      try {
        const picked = await api.pick();
        if (!picked) return;
        filesUi.search = '';
        toast(`${picked.name} added to the sidebar`, { type: 'success' });
        ctx.navigate('files', { root: picked.id, path: '' }, { replace: true });
      } catch (error) {
        toast(errorText(error, 'Could not add that folder'), { type: 'error' });
      }
    });
  });
  root.querySelectorAll('[data-files-new-folder]').forEach((button) => {
    if (button.closest('[data-files-content]')) return;
    button.addEventListener('click', openNewFolder);
  });
  root.querySelector('[data-files-open-folder]')?.addEventListener('click', async () => {
    try {
      await api.open(directory.root.id, directory.path);
    } catch (error) {
      toast(errorText(error, `Could not open the folder in ${platformLabel}`), { type: 'error' });
    }
  });

  paintContent();
}
