import { icon } from '../icons.js';
import {
  escapeHtml,
  timeAgo,
  formatBytes,
  prettySource,
  debounce,
  toast,
  acceleratorLabel,
  openModal,
  confirmDialog,
  setBusy
} from '../ui.js';
import { state, captures } from '../state.js';
import { SMART_COLLECTIONS } from '../data.js';

function matchesCollection(item, collection) {
  if (collection === 'all') return true;
  if (collection === 'favorites') return Boolean(item.favorite);
  if (collection === 'design') return (item.tags || []).some((tag) => ['design', 'web', 'luxury', 'dashboard', 'ui'].includes(tag));
  if (collection === 'code') return (item.tags || []).some((tag) => ['code', 'typescript', 'javascript', 'ai'].includes(tag)) || item.source === 'code';
  if (collection === 'game') return item.source === 'game' || (item.tags || []).includes('game');
  if (collection === 'long') return item.height > 1500 || (item.tags || []).some((tag) => ['long capture', 'scrolling'].includes(tag));
  return true;
}

function collectionCounts(list) {
  return Object.fromEntries(SMART_COLLECTIONS.map((collection) => [collection.id, list.filter((item) => matchesCollection(item, collection.id)).length]));
}

function galleryCard(item, selected = false, selectMode = false) {
  return `
    <article class="gallery-card ${selected ? 'selected' : ''} ${selectMode ? 'is-selecting' : ''} ${item.demo ? 'is-sample' : ''}" data-id="${item.id}" tabindex="0" role="button" aria-label="${escapeHtml(item.title)}">
      <div class="gallery-media">
        <img src="${escapeHtml(item.thumbnailUrl || item.url || item.src)}" alt="${escapeHtml(item.title)}" loading="lazy">
        <div class="gallery-media-top">
          <span class="badge ${item.demo ? 'blue' : 'accent'}">${item.demo ? 'Sample' : prettySource(item.source)}</span>
          ${item.kind === 'gif' ? `<span class="badge green">GIF</span>` : ''}
        </div>
        ${item.demo ? '' : `<span class="gallery-select-mark" aria-hidden="true">${icon('check', 12)}</span>`}
        <div class="gallery-hover">
          ${item.demo ? '' : `<button class="icon-btn" data-card-action="select" type="button" data-tip="${selected ? 'Deselect' : 'Select'}">${icon('check', 14)}</button>`}
          <button class="icon-btn" data-card-action="preview" type="button" data-tip="Open">${icon('eye', 14)}</button>
          <button class="icon-btn" data-card-action="edit" type="button" data-tip="Edit">${icon('editor', 14)}</button>
          <button class="icon-btn" data-card-action="copy" type="button" data-tip="Copy">${icon('copy', 14)}</button>
          <button class="icon-btn" data-card-action="share" type="button" data-tip="Share">${icon('share', 14)}</button>
        </div>
        <span class="gallery-size">${item.width && item.height ? `${item.width} × ${item.height}` : item.kind === 'gif' ? 'GIF' : ''}</span>
      </div>
      <div class="gallery-info">
        <div class="gallery-title-row">
          <b title="${escapeHtml(item.title)}">${escapeHtml(item.title)}</b>
          <button class="gallery-fav ${item.favorite ? 'on' : ''}" data-card-action="favorite" type="button" aria-label="Toggle favorite">${icon(item.favorite ? 'starFill' : 'star', 14)}</button>
        </div>
        <div class="gallery-meta">
          <span>${icon(item.demo ? 'sparkle' : 'clock', 10)} ${item.demo ? 'Curated sample' : timeAgo(item.createdAt)}</span>
          ${item.bytes ? `<span>${formatBytes(item.bytes)}</span>` : ''}
        </div>
        <div class="gallery-tags">
          ${(item.tags || []).slice(0, 3).map((tag) => `<span class="gallery-tag">${escapeHtml(tag)}</span>`).join('')}
          ${(item.tags || []).length > 3 ? `<span class="gallery-tag more">+${item.tags.length - 3}</span>` : ''}
        </div>
      </div>
    </article>
  `;
}

function galleryRow(item, selected = false, selectMode = false) {
  return `
    <article class="gallery-row ${selected ? 'selected' : ''} ${selectMode ? 'is-selecting' : ''} ${item.demo ? 'is-sample' : ''}" data-id="${item.id}" tabindex="0" role="button">
      <div class="gallery-row-thumb">
        <img src="${escapeHtml(item.thumbnailUrl || item.url || item.src)}" alt="" loading="lazy">
        ${item.kind === 'gif' ? `<span class="badge green">GIF</span>` : ''}
        ${item.demo ? '' : `<span class="gallery-select-mark" aria-hidden="true">${icon('check', 11)}</span>`}
      </div>
      <div class="gallery-row-main">
        <div class="gallery-row-title"><b>${escapeHtml(item.title)}</b>${item.demo ? `<span class="badge blue">Sample</span>` : ''}</div>
        <div class="gallery-row-tags">${(item.tags || []).slice(0, 4).map((tag) => `<span class="gallery-tag">${escapeHtml(tag)}</span>`).join('')}</div>
      </div>
      <div class="gallery-row-cell">${icon('layout', 12)} ${escapeHtml(prettySource(item.source))}</div>
      <div class="gallery-row-cell">${item.width && item.height ? `${item.width} × ${item.height}` : '—'}</div>
      <div class="gallery-row-cell">${item.bytes ? formatBytes(item.bytes) : '—'}</div>
      <div class="gallery-row-cell">${item.demo ? 'Sample' : timeAgo(item.createdAt)}</div>
      <div class="gallery-row-actions">
        ${item.demo ? '' : `<button class="icon-btn sm" data-card-action="select" type="button" data-tip="${selected ? 'Deselect' : 'Select'}">${icon('check', 13)}</button>`}
        <button class="icon-btn sm ${item.favorite ? 'active' : ''}" data-card-action="favorite" type="button" data-tip="Favorite">${icon(item.favorite ? 'starFill' : 'star', 13)}</button>
        <button class="icon-btn sm" data-card-action="edit" type="button" data-tip="Edit">${icon('editor', 13)}</button>
        <button class="icon-btn sm" data-card-action="share" type="button" data-tip="Share">${icon('share', 13)}</button>
      </div>
    </article>
  `;
}

export function renderGallery(ctx, root, params = {}) {
  const all = captures();
  const counts = collectionCounts(all);
  let collection = params.collection || 'all';
  let query = params.query || '';
  let sort = 'newest';
  let view = localStorage.getItem('snapx.galleryView') || 'grid';
  let favoritesOnly = false;
  let selectMode = false;
  const selected = new Set();

  const tags = [...new Set(all.flatMap((item) => item.tags || []))].slice(0, 14);
  const totalBytes = all.reduce((sum, item) => sum + (Number(item.bytes) || 0), 0);

  root.innerHTML = `
    <div class="page gallery-page">
      <div class="page-head">
        <div class="page-head-copy">
          <div class="eyebrow"><span class="eyebrow-dot"></span>Library<span class="line"></span>${all.length} captures · ${formatBytes(totalBytes)}</div>
          <h1 class="page-title">Every pixel, <span class="grad">beautifully kept.</span></h1>
          <p class="page-sub">Search, tag and revisit everything you capture. Samples are marked so you always know what came from you.</p>
        </div>
        <div class="page-actions">
          <button class="btn btn-secondary" data-action="import" type="button">${icon('imagePlus', 14)} Import image</button>
          <button class="btn btn-primary" data-mode="region" type="button">${icon('camera', 15)} New capture</button>
        </div>
      </div>

      <section class="gallery-toolbar card">
        <div class="gallery-search search-input">
          ${icon('search', 15)}
          <input type="search" placeholder="Search titles, tags, sources…" value="${escapeHtml(query)}" data-gallery-search aria-label="Search captures">
          <kbd>${acceleratorLabel('CommandOrControl+K')}</kbd>
        </div>
        <div class="gallery-toolbar-divider"></div>
        <div class="chip-row gallery-collections">
          ${SMART_COLLECTIONS.map((entry) => `<button class="chip ${entry.id === collection ? 'active' : ''}" data-collection="${entry.id}" type="button">${entry.label}<span class="chip-count">${counts[entry.id]}</span></button>`).join('')}
        </div>
        <div class="gallery-toolbar-right">
          <button class="icon-btn ${favoritesOnly ? 'active' : ''}" data-favorites-toggle type="button" data-tip="Favorites only">${icon('star', 15)}</button>
          <button class="icon-btn" data-select-toggle type="button" data-tip="Select multiple">${icon('check', 15)}</button>
          <select class="select select-compact" data-gallery-sort aria-label="Sort captures">
            <option value="newest">Newest first</option>
            <option value="oldest">Oldest first</option>
            <option value="largest">Largest first</option>
            <option value="name">Name A–Z</option>
          </select>
          <div class="segmented view-toggle" data-view-toggle>
            <button type="button" data-view="grid" class="${view === 'grid' ? 'active' : ''}" aria-label="Grid view">${icon('grid', 13)}</button>
            <button type="button" data-view="list" class="${view === 'list' ? 'active' : ''}" aria-label="List view">${icon('list', 13)}</button>
          </div>
        </div>
      </section>

      <div class="gallery-tag-bar">
        <span class="gallery-tag-label">${icon('tag', 12)} Popular tags</span>
        ${tags.map((tag) => `<button class="tag-filter" data-tag-filter="${escapeHtml(tag)}" type="button">#${escapeHtml(tag)}</button>`).join('')}
      </div>

      <div class="gallery-results-head">
        <span data-gallery-count>${all.length} captures</span>
        <span class="gallery-sort-note">${icon('shieldCheck', 11)} Stored locally on this device</span>
      </div>
      <div class="gallery-grid" data-gallery-grid></div>
      <div class="gallery-empty" data-gallery-empty hidden>
        <div class="empty-orb">${icon('gallery', 30)}</div>
        <h3>No captures match that search</h3>
        <p>Try a different keyword, or clear your filters to see everything again.</p>
        <button class="btn btn-secondary" data-clear-filters type="button">${icon('rotate', 14)} Clear filters</button>
      </div>
      <button class="gallery-drop-card" data-action="import-drop" type="button">
        <span class="gallery-drop-icon">${icon('imagePlus', 20)}</span>
        <span><b>Drop images anywhere</b><small>Add them to your library or open straight in the editor</small></span>
        ${icon('arrowRight', 14)}
      </button>

      <div class="gallery-bulk-bar" data-bulk-bar hidden>
        <span class="bulk-count"><b data-bulk-count>0</b> selected</span>
        <span class="bulk-divider"></span>
        <button class="bulk-action" data-bulk-action="all" type="button">${icon('check', 12)} Select all</button>
        <button class="bulk-action" data-bulk-action="clear" type="button">${icon('x', 12)} Clear</button>
        <span class="bulk-divider"></span>
        <button class="bulk-action" data-bulk-action="favorite" type="button">${icon('star', 12)} Favorite</button>
        <button class="bulk-action" data-bulk-action="tag" type="button">${icon('tag', 12)} Tag</button>
        <button class="bulk-action" data-bulk-action="export" type="button">${icon('download', 12)} Export</button>
        <button class="bulk-action danger" data-bulk-action="delete" type="button">${icon('trash', 12)} Delete</button>
      </div>
    </div>
  `;

  const grid = root.querySelector('[data-gallery-grid]');
  const empty = root.querySelector('[data-gallery-empty]');
  const countEl = root.querySelector('[data-gallery-count]');
  const bulkBar = root.querySelector('[data-bulk-bar]');
  const bulkCount = root.querySelector('[data-bulk-count]');
  const selectToggle = root.querySelector('[data-select-toggle]');

  const updateBulk = () => {
    for (const id of [...selected]) {
      const item = all.find((entry) => entry.id === id);
      if (!item || item.demo) selected.delete(id);
    }
    const visible = selected.size > 0 || selectMode;
    if (bulkBar) bulkBar.hidden = !visible;
    if (bulkCount) bulkCount.textContent = String(selected.size);
    selectToggle?.classList.toggle('active', selectMode);
    grid.classList.toggle('selecting', selectMode);
    grid.querySelectorAll('[data-id]').forEach((card) => {
      card.classList.toggle('selected', selected.has(card.dataset.id));
      card.classList.toggle('is-selecting', selectMode);
    });
  };

  const toggleSelection = (item) => {
    if (!item) return;
    if (item.demo) {
      toast('Curated samples stay read-only', { type: 'info', detail: 'Select one of your own captures to batch edit it.' });
      return;
    }
    selectMode = true;
    if (selected.has(item.id)) selected.delete(item.id);
    else selected.add(item.id);
    updateBulk();
  };

  const getFiltered = () => {
    let list = all.filter((item) => matchesCollection(item, collection));
    if (favoritesOnly) list = list.filter((item) => item.favorite);
    if (query) {
      const q = query.toLowerCase();
      list = list.filter((item) => [item.title, item.source, ...(item.tags || [])].join(' ').toLowerCase().includes(q));
    }
    const sorters = {
      newest: (a, b) => new Date(b.createdAt) - new Date(a.createdAt),
      oldest: (a, b) => new Date(a.createdAt) - new Date(b.createdAt),
      largest: (a, b) => (b.bytes || 0) - (a.bytes || 0),
      name: (a, b) => String(a.title).localeCompare(String(b.title))
    };
    return list.sort(sorters[sort] || sorters.newest);
  };

  const runBulkAction = async (action) => {
    const ids = [...selected];
    if (action === 'all') {
      getFiltered().filter((item) => !item.demo).forEach((item) => selected.add(item.id));
      updateBulk();
      return;
    }
    if (action === 'clear') {
      selected.clear();
      selectMode = false;
      paint();
      return;
    }
    if (!ids.length) {
      toast('Select at least one capture first', { type: 'info' });
      return;
    }
    const items = ids.map((id) => all.find((item) => item.id === id)).filter((item) => item && !item.demo);
    if (!items.length) {
      toast('Curated samples stay read-only', { type: 'info' });
      return;
    }

    if (action === 'favorite') {
      const next = !items.every((item) => item.favorite);
      try {
        await window.snapx.gallery.batchUpdate(ids, { favorite: next });
        await ctx.refreshGallery({ silent: true });
        toast(next ? `Favorited ${items.length} capture${items.length === 1 ? '' : 's'}` : `Removed ${items.length} from favorites`, { type: 'success' });
        ctx.rerenderCurrent?.();
      } catch (error) {
        toast(error.message || 'Could not update favorites', { type: 'error' });
      }
      return;
    }

    if (action === 'tag') {
      let mode = 'add';
      const modal = openModal({
        title: `Tag ${items.length} capture${items.length === 1 ? '' : 's'}`,
        subtitle: 'Add or remove one tag across the whole selection.',
        size: 'sm',
        className: 'bulk-tag-modal',
        content: `
          <div class="bulk-tag-preview">
            ${items.slice(0, 5).map((item) => `<img src="${escapeHtml(item.thumbnailUrl || item.url || item.src)}" alt="" title="${escapeHtml(item.title)}">`).join('')}
            ${items.length > 5 ? `<span>+${items.length - 5}</span>` : ''}
          </div>
          <div class="segmented" data-tag-mode>
            <button class="active" data-tag-mode-value="add" type="button">Add tag</button>
            <button data-tag-mode-value="remove" type="button">Remove tag</button>
          </div>
          <input class="input" data-bulk-tag-input placeholder="e.g. client-work" maxlength="32" autocomplete="off" style="margin-top:12px">
        `,
        footer: `
          <button class="btn btn-secondary" data-tag-cancel type="button">Cancel</button>
          <button class="btn btn-primary" data-tag-apply type="button">${icon('tag', 14)} Apply tag</button>
        `
      });
      const input = modal.modal.querySelector('[data-bulk-tag-input]');
      modal.modal.querySelectorAll('[data-tag-mode-value]').forEach((button) => {
        button.addEventListener('click', () => {
          mode = button.dataset.tagModeValue;
          modal.modal.querySelectorAll('[data-tag-mode-value]').forEach((entry) => entry.classList.toggle('active', entry === button));
          modal.modal.querySelector('[data-tag-apply]').innerHTML = `${icon('tag', 14)} ${mode === 'add' ? 'Add tag' : 'Remove tag'}`;
        });
      });
      const apply = async () => {
        const tag = input.value.trim().toLowerCase();
        if (!tag) {
          toast('Type a tag first', { type: 'info' });
          input.focus();
          return;
        }
        try {
          await window.snapx.gallery.batchTag(ids, mode === 'add' ? { add: [tag] } : { remove: [tag] });
          modal.close();
          await ctx.refreshGallery({ silent: true });
          toast(mode === 'add' ? `#${tag} added to ${items.length} captures` : `#${tag} removed from ${items.length} captures`, { type: 'success' });
          ctx.rerenderCurrent?.();
        } catch (error) {
          toast(error.message || 'Could not update tags', { type: 'error' });
        }
      };
      modal.modal.querySelector('[data-tag-cancel]')?.addEventListener('click', () => modal.close());
      modal.modal.querySelector('[data-tag-apply]')?.addEventListener('click', apply);
      input?.addEventListener('keydown', (event) => {
        if (event.key === 'Enter') {
          event.preventDefault();
          apply();
        }
      });
      return;
    }

    if (action === 'export') {
      try {
        const result = await window.snapx.gallery.batchExport(ids);
        if (result) {
          toast(`Exported ${result.count} capture${result.count === 1 ? '' : 's'}`, { type: 'success', detail: result.directory });
        }
      } catch (error) {
        toast(error.message || 'Could not export captures', { type: 'error' });
      }
      return;
    }

    if (action === 'delete') {
      const yes = await confirmDialog({
        title: `Delete ${items.length} capture${items.length === 1 ? '' : 's'}?`,
        message: 'The images, thumbnails, and saved versions will be removed from this device. This cannot be undone.',
        confirmLabel: `Delete ${items.length}`,
        danger: true
      });
      if (!yes) return;
      try {
        const count = await window.snapx.gallery.batchRemove(ids);
        await ctx.refreshGallery({ silent: true });
        toast(`Deleted ${count} capture${count === 1 ? '' : 's'}`, { type: 'success' });
        ctx.rerenderCurrent?.();
      } catch (error) {
        toast(error.message || 'Could not delete captures', { type: 'error' });
      }
    }
  };

  const paint = () => {
    const list = getFiltered();
    grid.className = `gallery-grid ${view === 'list' ? 'list-view' : ''} ${selectMode ? 'selecting' : ''}`;
    grid.innerHTML = list.map((item) => (view === 'list'
      ? galleryRow(item, selected.has(item.id), selectMode)
      : galleryCard(item, selected.has(item.id), selectMode))).join('');
    empty.hidden = list.length > 0;
    countEl.textContent = `${list.length} capture${list.length === 1 ? '' : 's'}`;
    updateBulk();
    grid.querySelectorAll('[data-id]').forEach((card) => {
      card.addEventListener('click', (event) => {
        const actionButton = event.target.closest('[data-card-action]');
        const item = all.find((entry) => entry.id === card.dataset.id);
        if (!item) return;
        if (actionButton?.dataset.cardAction === 'select') {
          event.stopPropagation();
          toggleSelection(item);
          return;
        }
        if (selectMode && !actionButton) {
          toggleSelection(item);
          return;
        }
        if (actionButton) {
          event.stopPropagation();
          handleCardAction(ctx, item, actionButton.dataset.cardAction, () => paint());
          return;
        }
        ctx.openPreview(item, { list });
      });
      card.addEventListener('keydown', (event) => {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault();
          const item = all.find((entry) => entry.id === card.dataset.id);
          if (!item) return;
          if (selectMode) toggleSelection(item);
          else ctx.openPreview(item, { list });
        }
      });
    });
    if (params.highlight) {
      requestAnimationFrame(() => {
        const target = grid.querySelector(`[data-id="${CSS.escape(params.highlight)}"]`);
        target?.scrollIntoView({ block: 'center', behavior: 'smooth' });
        target?.classList.add('highlight');
      });
    }
  };

  const searchInput = root.querySelector('[data-gallery-search]');
  searchInput.addEventListener('input', debounce(() => {
    query = searchInput.value.trim();
    paint();
  }, 120));

  root.querySelectorAll('[data-collection]').forEach((button) => {
    button.addEventListener('click', () => {
      collection = button.dataset.collection;
      root.querySelectorAll('[data-collection]').forEach((entry) => entry.classList.toggle('active', entry === button));
      paint();
    });
  });

  root.querySelector('[data-favorites-toggle]')?.addEventListener('click', (event) => {
    favoritesOnly = !favoritesOnly;
    event.currentTarget.classList.toggle('active', favoritesOnly);
    paint();
  });

  selectToggle?.addEventListener('click', () => {
    selectMode = !selectMode;
    if (!selectMode) selected.clear();
    paint();
  });

  root.querySelectorAll('[data-bulk-action]').forEach((button) => {
    button.addEventListener('click', () => runBulkAction(button.dataset.bulkAction));
  });

  root.querySelector('[data-gallery-sort]')?.addEventListener('change', (event) => {
    sort = event.target.value;
    paint();
  });

  root.querySelectorAll('[data-view]').forEach((button) => {
    button.addEventListener('click', () => {
      view = button.dataset.view;
      localStorage.setItem('snapx.galleryView', view);
      root.querySelectorAll('[data-view]').forEach((entry) => entry.classList.toggle('active', entry === button));
      paint();
    });
  });

  root.querySelectorAll('[data-tag-filter]').forEach((button) => {
    button.addEventListener('click', () => {
      query = `#${button.dataset.tagFilter}`.replace('#', '');
      searchInput.value = query;
      collection = 'all';
      root.querySelectorAll('[data-collection]').forEach((entry) => entry.classList.toggle('active', entry.dataset.collection === 'all'));
      paint();
    });
  });

  root.querySelector('[data-clear-filters]')?.addEventListener('click', () => {
    query = '';
    collection = 'all';
    favoritesOnly = false;
    searchInput.value = '';
    root.querySelectorAll('[data-collection]').forEach((entry) => entry.classList.toggle('active', entry.dataset.collection === 'all'));
    root.querySelector('[data-favorites-toggle]')?.classList.remove('active');
    paint();
  });

  root.querySelector('[data-action="import"]')?.addEventListener('click', () => ctx.importImage('gallery'));
  root.querySelector('[data-action="import-drop"]')?.addEventListener('click', () => ctx.importImage('gallery'));
  root.querySelector('[data-mode="region"]')?.addEventListener('click', () => ctx.runCaptureMode('region'));

  paint();
}

function handleCardAction(ctx, item, action, repaint) {
  if (action === 'favorite') {
    toggleFavorite(ctx, item, repaint);
    return;
  }
  if (action === 'edit') {
    ctx.openEditor(item);
    return;
  }
  if (action === 'copy') {
    ctx.copyCapture(item);
    return;
  }
  if (action === 'share') {
    ctx.openShare(item);
    return;
  }
  ctx.openPreview(item);
}

async function toggleFavorite(ctx, item, repaint) {
  item.favorite = !item.favorite;
  repaint?.();
  if (item.demo) {
    toast(item.favorite ? 'Added to favorites' : 'Removed from favorites', { type: 'success' });
    return;
  }
  try {
    await window.snapx.gallery.update(item.id, { favorite: item.favorite });
    await ctx.refreshGallery({ silent: true });
    toast(item.favorite ? 'Added to favorites' : 'Removed from favorites', { type: 'success' });
  } catch (error) {
    item.favorite = !item.favorite;
    repaint?.();
    toast(error.message || 'Could not update favorite', { type: 'error' });
  }
}
