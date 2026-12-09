import { icon } from '../icons.js';
import {
  escapeHtml,
  timeAgo,
  formatBytes,
  debounce,
  toast,
  acceleratorLabel,
  openModal
} from '../ui.js';
import { state } from '../state.js';
import {
  AUTO_EVENT_LABELS,
  autoTriggerLabel,
  confidenceLabel,
  eventOffsetLabel
} from '../auto-events.js';

const TRIGGER_META = {
  audio: { label: 'Audio spike', icon: 'audioWave', className: 'audio' },
  loud: { label: 'Loud reaction', icon: 'volume', className: 'loud' },
  manual: { label: 'Manual mark', icon: 'bookmark', className: 'manual' },
  custom: { label: 'Custom event', icon: 'sparkle', className: 'custom' }
};

const FILTERS = [
  { id: 'all', label: 'All highlights' },
  { id: 'best', label: 'Best moments' },
  { id: 'favorites', label: 'Favorites' },
  { id: 'audio', label: 'Audio spikes' },
  { id: 'loud', label: 'Reactions' },
  { id: 'manual', label: 'Manual marks' }
];

function triggerMeta(trigger) {
  return TRIGGER_META[trigger] || TRIGGER_META.manual;
}

function triggerText(item) {
  const meta = triggerMeta(item.trigger);
  return item.trigger === 'custom' && item.eventLabel ? item.eventLabel : meta.label;
}

function formatClipDuration(ms) {
  const total = Math.max(0, Math.round((Number(ms) || 0) / 1000));
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
}

function formatDate(iso) {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return 'Unknown date';
  return date.toLocaleString([], {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit'
  });
}

function dayStart(value) {
  const date = value instanceof Date ? new Date(value) : new Date(value);
  date.setHours(0, 0, 0, 0);
  return date;
}

function starsMarkup(score, className = '') {
  const value = Math.max(1, Math.min(5, Math.round(Number(score) || 3)));
  return `<span class="autoclip-stars ${className}" title="${escapeHtml(confidenceLabel(value))}" aria-label="${escapeHtml(confidenceLabel(value))}">${'★'.repeat(value)}<i>${'★'.repeat(5 - value)}</i></span>`;
}

function thumbMarkup(item, size = '') {
  if (item.thumbnailUrl) {
    return `<img src="${escapeHtml(item.thumbnailUrl)}" alt="" loading="lazy">`;
  }
  return `
    <span class="autoclip-thumb-fallback ${size}">
      ${icon('video', size === 'sm' ? 16 : 24)}
      <b>${escapeHtml(item.eventLabel || autoTriggerLabel(item.trigger))}</b>
    </span>
  `;
}

function clipCard(item) {
  const meta = triggerMeta(item.trigger);
  const games = item.game ? `<span class="autoclip-card-game">${escapeHtml(item.game)}</span>` : '';
  return `
    <article class="autoclip-card" data-autoclip-id="${escapeHtml(item.id)}" tabindex="0" role="button" aria-label="Open ${escapeHtml(item.title)}">
      <div class="autoclip-thumb">
        ${thumbMarkup(item)}
        <span class="autoclip-trigger ${meta.className}">${icon(meta.icon, 10)} ${escapeHtml(triggerText(item))}</span>
        <span class="autoclip-duration">${formatClipDuration(item.durationMs)}</span>
        <span class="autoclip-thumb-play">${icon('play', 16)}</span>
        ${item.favorite ? `<span class="autoclip-fav-mark">${icon('starFill', 10)}</span>` : ''}
      </div>
      <div class="autoclip-card-body">
        <div class="autoclip-card-title">
          <b title="${escapeHtml(item.title)}">${escapeHtml(item.title)}</b>
          <button class="autoclip-icon-btn ${item.favorite ? 'on' : ''}" data-autoclip-favorite type="button" aria-label="${item.favorite ? 'Remove from favorites' : 'Add to favorites'}">${icon(item.favorite ? 'starFill' : 'star', 13)}</button>
        </div>
        <div class="autoclip-card-sub">
          <span>${icon('clock', 10)} ${timeAgo(item.createdAt)}</span>
          ${games}
        </div>
        <div class="autoclip-card-foot">
          ${starsMarkup(item.confidence)}
          <span>${eventOffsetLabel(item.eventOffsetMs)} · ${formatBytes(item.bytes || 0)}</span>
        </div>
        <div class="autoclip-card-tags">
          ${(item.tags || []).slice(0, 3).map((tag) => `<span>${escapeHtml(tag)}</span>`).join('')}
          ${(item.tags || []).length > 3 ? `<span>+${item.tags.length - 3}</span>` : ''}
        </div>
      </div>
    </article>
  `;
}

function clipRow(item) {
  const meta = triggerMeta(item.trigger);
  return `
    <article class="autoclip-row" data-autoclip-id="${escapeHtml(item.id)}" tabindex="0" role="button" aria-label="Open ${escapeHtml(item.title)}">
      <div class="autoclip-row-thumb">
        ${thumbMarkup(item, 'sm')}
        <span class="autoclip-duration">${formatClipDuration(item.durationMs)}</span>
      </div>
      <div class="autoclip-row-main">
        <div class="autoclip-row-title">
          <b>${escapeHtml(item.title)}</b>
          ${item.favorite ? `<span class="autoclip-row-star">${icon('starFill', 10)}</span>` : ''}
        </div>
        <span>${formatDate(item.createdAt)}${item.game ? ` · ${escapeHtml(item.game)}` : ''}</span>
      </div>
      <span class="autoclip-trigger ${meta.className}">${icon(meta.icon, 10)} ${escapeHtml(triggerText(item))}</span>
      <span class="autoclip-row-cell autoclip-row-stars">${starsMarkup(item.confidence)}</span>
      <span class="autoclip-row-cell autoclip-row-duration">${formatClipDuration(item.durationMs)}</span>
      <span class="autoclip-row-cell autoclip-row-size">${formatBytes(item.bytes || 0)}</span>
      <div class="autoclip-row-actions">
        <button class="autoclip-icon-btn ${item.favorite ? 'on' : ''}" data-autoclip-favorite type="button" aria-label="Favorite">${icon(item.favorite ? 'starFill' : 'star', 13)}</button>
        <button class="autoclip-icon-btn" data-autoclip-reveal type="button" aria-label="Show in folder">${icon('folderOpen', 13)}</button>
      </div>
    </article>
  `;
}

function statCard(label, value, detail, iconName, tone = '') {
  return `
    <div class="autoclip-stat ${tone}">
      <span class="autoclip-stat-icon">${icon(iconName, 16)}</span>
      <div><span>${label}</span><b>${value}</b><small>${detail}</small></div>
    </div>
  `;
}

function openPlaylistModal(items, startIndex = 0) {
  if (!items.length) {
    toast('No best moments yet', { type: 'info', detail: 'Highlights rated 4–5 stars appear in this playlist.' });
    return;
  }
  let index = Math.max(0, Math.min(items.length - 1, startIndex));
  const modal = openModal({
    title: 'Best moments',
    subtitle: `${items.length} highlight${items.length === 1 ? '' : 's'} · confidence 4–5`,
    size: 'xl',
    className: 'autoclip-playlist-modal',
    content: `
      <div class="autoclip-playlist">
        <div class="autoclip-playlist-stage">
          <video data-playlist-video controls playsinline></video>
        </div>
        <div class="autoclip-playlist-copy">
          <span class="pill gold" data-playlist-count></span>
          <h3 data-playlist-title></h3>
          <p data-playlist-meta></p>
          <div class="autoclip-playlist-tags" data-playlist-tags></div>
        </div>
        <div class="autoclip-playlist-actions">
          <button class="btn btn-secondary btn-sm" data-playlist-prev type="button">${icon('chevronLeft', 13)} Previous</button>
          <button class="btn btn-primary btn-sm" data-playlist-next type="button">Next ${icon('chevronRight', 13)}</button>
        </div>
      </div>
    `,
    onClose: () => modal.modal.querySelector('video')?.pause()
  });
  const video = modal.modal.querySelector('[data-playlist-video]');
  const title = modal.modal.querySelector('[data-playlist-title]');
  const meta = modal.modal.querySelector('[data-playlist-meta]');
  const count = modal.modal.querySelector('[data-playlist-count]');
  const tags = modal.modal.querySelector('[data-playlist-tags]');
  const prev = modal.modal.querySelector('[data-playlist-prev]');
  const next = modal.modal.querySelector('[data-playlist-next]');

  const paint = () => {
    const item = items[index];
    video.src = item.url || '';
    video.play().catch(() => {});
    count.textContent = `${index + 1} of ${items.length}`;
    title.textContent = item.title;
    meta.textContent = `${formatDate(item.createdAt)}${item.game ? ` · ${item.game}` : ''} · ${formatClipDuration(item.durationMs)} · ${confidenceLabel(item.confidence)}`;
    tags.innerHTML = (item.tags || []).slice(0, 5).map((tag) => `<span>${escapeHtml(tag)}</span>`).join('');
    prev.disabled = index === 0;
    next.disabled = index >= items.length - 1;
  };

  prev.addEventListener('click', () => {
    index = Math.max(0, index - 1);
    paint();
  });
  next.addEventListener('click', () => {
    index = Math.min(items.length - 1, index + 1);
    paint();
  });
  video.addEventListener('ended', () => {
    if (index < items.length - 1) {
      index += 1;
      paint();
    }
  });
  paint();
}

function openDetailModal(item, onChanged) {
  let current = item;
  const markerPercent = Math.max(0, Math.min(100, ((Number(item.eventOffsetMs) || 0) / Math.max(1, item.durationMs)) * 100));
  const meta = triggerMeta(item.trigger);
  const modal = openModal({
    title: item.title,
    subtitle: `${formatDate(item.createdAt)} · ${item.fileName}`,
    size: 'xl',
    className: 'autoclip-detail-modal',
    content: `
      <div class="autoclip-detail">
        <div class="autoclip-detail-main">
          <div class="autoclip-detail-stage">
            <video src="${escapeHtml(item.url || '')}" controls autoplay playsinline></video>
          </div>
          <div class="autoclip-detail-marker">
            <span class="autoclip-detail-marker-track"><i style="left:${markerPercent}%"></i></span>
            <div class="autoclip-detail-marker-labels">
              <span>Clip start</span>
              <span>${icon(meta.icon, 10)} ${escapeHtml(triggerText(item))} · ${eventOffsetLabel(item.eventOffsetMs)}</span>
              <span>Clip end</span>
            </div>
          </div>
          <div class="autoclip-detail-facts">
            <span><b>Confidence</b>${starsMarkup(item.confidence)}</span>
            <span><b>Duration</b>${formatClipDuration(item.durationMs)}</span>
            <span><b>Resolution</b>${item.width && item.height ? `${item.width} × ${item.height}` : '—'}</span>
            <span><b>File size</b>${formatBytes(item.bytes || 0)}</span>
          </div>
        </div>
        <div class="autoclip-detail-side">
          <div class="autoclip-detail-badges">
            <span class="autoclip-trigger ${meta.className}">${icon(meta.icon, 10)} ${escapeHtml(triggerText(item))}</span>
            <button class="autoclip-icon-btn ${item.favorite ? 'on' : ''}" data-detail-favorite type="button" aria-label="Favorite">${icon(item.favorite ? 'starFill' : 'star', 14)}</button>
          </div>
          <div class="field">
            <label class="field-label">Title</label>
            <input class="input" data-detail-title maxlength="120" value="${escapeHtml(item.title)}" autocomplete="off">
          </div>
          <div class="field">
            <label class="field-label">Game or session</label>
            <input class="input" data-detail-game maxlength="60" value="${escapeHtml(item.game || '')}" placeholder="e.g. Valorant ranked" autocomplete="off">
          </div>
          <div class="field">
            <label class="field-label">Event label</label>
            <select class="select" data-detail-label>
              ${[...new Set([item.eventLabel, ...AUTO_EVENT_LABELS].filter(Boolean))].map((label) => `<option value="${escapeHtml(label)}" ${label === item.eventLabel ? 'selected' : ''}>${escapeHtml(label)}</option>`).join('')}
            </select>
          </div>
          <div class="field">
            <label class="field-label">Tags</label>
            <input class="input" data-detail-tags maxlength="240" value="${escapeHtml((item.tags || []).join(', '))}" placeholder="clutch, ranked, ace" autocomplete="off">
          </div>
          <div class="autoclip-detail-note">${icon('shieldCheck', 11)} Stored locally in Videos/SnapX Pro. Nothing is uploaded.</div>
        </div>
      </div>
    `,
    footer: `
      <button class="btn btn-danger btn-sm" data-detail-delete type="button">${icon('trash', 12)} Delete</button>
      <button class="btn btn-secondary btn-sm" data-detail-reveal type="button">${icon('folderOpen', 12)} Show in folder</button>
      <span class="modal-foot-spacer"></span>
      <button class="btn btn-secondary" data-detail-cancel type="button">Close</button>
      <button class="btn btn-primary" data-detail-save type="button">${icon('save', 13)} Save details</button>
    `,
    onClose: () => modal.modal.querySelector('video')?.pause()
  });

  const titleInput = modal.modal.querySelector('[data-detail-title]');
  const gameInput = modal.modal.querySelector('[data-detail-game]');
  const labelSelect = modal.modal.querySelector('[data-detail-label]');
  const tagsInput = modal.modal.querySelector('[data-detail-tags]');
  const favoriteBtn = modal.modal.querySelector('[data-detail-favorite]');
  const deleteBtn = modal.modal.querySelector('[data-detail-delete]');

  const paintFavorite = () => {
    favoriteBtn.classList.toggle('on', Boolean(current.favorite));
    favoriteBtn.innerHTML = icon(current.favorite ? 'starFill' : 'star', 14);
  };

  favoriteBtn.addEventListener('click', async () => {
    const next = !current.favorite;
    try {
      current = { ...current, ...(await window.snapx.autoclip.update(current.id, { favorite: next })) };
      paintFavorite();
      onChanged?.();
    } catch (error) {
      toast(error.message || 'Could not update that highlight', { type: 'error' });
    }
  });

  modal.modal.querySelector('[data-detail-reveal]')?.addEventListener('click', () => {
    window.snapx.autoclip.reveal(current.id).catch(() => {});
  });

  modal.modal.querySelector('[data-detail-cancel]')?.addEventListener('click', () => modal.close());

  modal.modal.querySelector('[data-detail-save]')?.addEventListener('click', async (event) => {
    const button = event.currentTarget;
    const tags = tagsInput.value.split(',').map((tag) => tag.trim()).filter(Boolean).slice(0, 12);
    button.disabled = true;
    try {
      current = {
        ...current,
        ...(await window.snapx.autoclip.update(current.id, {
          title: titleInput.value.trim() || current.title,
          game: gameInput.value.trim(),
          eventLabel: labelSelect.value,
          tags
        }))
      };
      onChanged?.();
      modal.close();
      toast('Highlight details saved', { type: 'success' });
    } catch (error) {
      button.disabled = false;
      toast(error.message || 'Could not save those details', { type: 'error' });
    }
  });

  deleteBtn.addEventListener('click', async () => {
    if (!deleteBtn.dataset.armed) {
      deleteBtn.dataset.armed = '1';
      deleteBtn.innerHTML = `${icon('alert', 12)} Delete again`;
      setTimeout(() => {
        if (!deleteBtn.isConnected) return;
        delete deleteBtn.dataset.armed;
        deleteBtn.innerHTML = `${icon('trash', 12)} Delete`;
      }, 4000);
      return;
    }
    deleteBtn.disabled = true;
    try {
      await window.snapx.autoclip.remove(current.id);
      modal.close();
      toast('Highlight deleted', { type: 'success' });
      onChanged?.();
    } catch (error) {
      deleteBtn.disabled = false;
      toast(error.message || 'Could not delete that highlight', { type: 'error' });
    }
  });
}

export async function renderAutoClip(ctx, root) {
  let clips = Array.isArray(state.autoclips) ? [...state.autoclips] : [];
  let query = '';
  let filter = 'all';
  let sort = 'newest';
  let view = localStorage.getItem('snapx.autoclipView') || 'grid';
  let timelineMode = '24h';
  let range = null;

  if (window.snapx?.autoclip?.list) {
    try {
      clips = await window.snapx.autoclip.list();
      state.autoclips = clips;
    } catch {
      toast('Could not load the AutoClip library', { type: 'error' });
    }
  }

  const shortcut = state.settings?.shortcuts?.autoMark || 'CommandOrControl+Shift+7';

  root.innerHTML = `
    <div class="page autoclip-page">
      <div class="page-head">
        <div class="page-head-copy">
          <div class="eyebrow"><span class="eyebrow-dot"></span>AutoClip<span class="line"></span>Local highlight engine</div>
          <h1 class="page-title">Your best moments, <span class="grad">caught in the act.</span></h1>
          <p class="page-sub">A rolling local buffer watches gameplay audio, saves the moments before and after, and rates every highlight. Detection and storage never leave this device.</p>
        </div>
        <div class="page-actions">
          <button class="btn btn-secondary" data-autoclip-folder type="button">${icon('folderOpen', 14)} Open clips folder</button>
          <button class="btn btn-primary" data-autoclip-start type="button">${icon('sparkle', 14)} Start AutoClip</button>
        </div>
      </div>

      <div class="autoclip-stats" data-autoclip-stats></div>

      <section class="card autoclip-timeline-card">
        <div class="autoclip-section-head">
          <div>
            <span class="preview-side-label">Highlight timeline</span>
            <h3>When the action happened</h3>
          </div>
          <div class="segmented autoclip-range-switch" data-timeline-range>
            <button class="${timelineMode === '24h' ? 'active' : ''}" data-range-mode="24h" type="button">24 hours</button>
            <button class="${timelineMode === '7d' ? 'active' : ''}" data-range-mode="7d" type="button">7 days</button>
            <button class="${timelineMode === '30d' ? 'active' : ''}" data-range-mode="30d" type="button">30 days</button>
          </div>
        </div>
        <div class="autoclip-timeline" data-autoclip-timeline></div>
        <div class="autoclip-timeline-foot">
          <span data-range-caption></span>
          <button class="autoclip-clear-range" data-clear-range type="button" hidden>${icon('x', 11)} Clear window</button>
        </div>
      </section>

      <div class="autoclip-body">
        <div class="autoclip-main">
          <section class="autoclip-toolbar card">
            <div class="autoclip-search search-input">
              ${icon('search', 15)}
              <input type="search" placeholder="Search highlights, games, tags…" data-autoclip-search aria-label="Search AutoClips" value="${escapeHtml(query)}">
            </div>
            <div class="autoclip-filter-row">
              ${FILTERS.map((entry) => `<button class="chip ${entry.id === filter ? 'active' : ''}" data-autoclip-filter="${entry.id}" type="button">${entry.label}</button>`).join('')}
            </div>
            <div class="autoclip-toolbar-right">
              <select class="select select-compact" data-autoclip-sort aria-label="Sort highlights">
                <option value="newest">Newest first</option>
                <option value="oldest">Oldest first</option>
                <option value="confidence">Best rated</option>
                <option value="longest">Longest clip</option>
              </select>
              <div class="segmented view-toggle" data-autoclip-view>
                <button type="button" data-autoclip-viewmode="grid" class="${view === 'grid' ? 'active' : ''}" aria-label="Grid view">${icon('grid', 13)}</button>
                <button type="button" data-autoclip-viewmode="list" class="${view === 'list' ? 'active' : ''}" aria-label="List view">${icon('list', 13)}</button>
              </div>
            </div>
          </section>

          <div class="autoclip-results-head">
            <span data-autoclip-count>0 highlights</span>
            <span class="autoclip-local-note">${icon('shieldCheck', 11)} Detection and clips stay on this device</span>
          </div>
          <div class="autoclip-grid" data-autoclip-grid></div>
          <div class="autoclip-empty card" data-autoclip-empty hidden>
            <div class="empty-orb">${icon('sparkle', 28)}</div>
            <h3 data-empty-title>No highlights yet</h3>
            <p data-empty-copy>Start the AutoClip watcher and play normally. Audio spikes, loud reactions, and manual marks become clips automatically.</p>
            <div class="autoclip-empty-actions">
              <button class="btn btn-primary" data-autoclip-start type="button">${icon('sparkle', 14)} Start AutoClip watcher</button>
              <button class="btn btn-secondary" data-autoclip-clear type="button">${icon('rotate', 14)} Clear filters</button>
            </div>
          </div>
        </div>

        <aside class="autoclip-rail">
          <section class="card autoclip-heatmap-card">
            <div class="autoclip-section-head compact">
              <div><span class="preview-side-label">Moment heatmap</span><h3>When you pop off</h3></div>
              <span class="pill blue">${icon('clock', 10)} 7 days</span>
            </div>
            <div class="autoclip-heatmap" data-autoclip-heatmap></div>
            <div class="autoclip-heat-legend"><span>Quiet</span><i></i><i></i><i></i><i></i><span>Hot</span></div>
          </section>

          <section class="card autoclip-best-card">
            <div class="autoclip-section-head compact">
              <div><span class="preview-side-label">Best moments</span><h3>Confidence 4–5</h3></div>
              <button class="autoclip-icon-btn" data-best-play type="button" data-tip="Play best moments" aria-label="Play best moments">${icon('play', 13)}</button>
            </div>
            <div class="autoclip-best-list" data-autoclip-best></div>
          </section>

          <section class="card autoclip-watch-card">
            <span class="autoclip-live"><i></i> Local watcher</span>
            <h3>One buffer. Zero missed moments.</h3>
            <p>SnapX keeps the last ${state.settings?.autoclip?.bufferSeconds || 60} seconds in memory. When the action spikes, it saves the before and after window and rates the result.</p>
            <div class="autoclip-signal-list">
              <span>${icon('audioWave', 11)} Audio spikes</span>
              <span>${icon('volume', 11)} Loud reactions</span>
              <span>${icon('bookmark', 11)} Manual marks</span>
            </div>
            <div class="autoclip-shortcut-note">${icon('keyboard', 11)} Mark anytime with <kbd>${acceleratorLabel(shortcut)}</kbd></div>
            <button class="btn btn-primary btn-sm autoclip-watch-start" data-autoclip-start type="button">${icon('sparkle', 13)} Open AutoClip watcher</button>
          </section>
        </aside>
      </div>
    </div>
  `;

  const statsEl = root.querySelector('[data-autoclip-stats]');
  const timelineEl = root.querySelector('[data-autoclip-timeline]');
  const rangeCaption = root.querySelector('[data-range-caption]');
  const clearRangeBtn = root.querySelector('[data-clear-range]');
  const heatmapEl = root.querySelector('[data-autoclip-heatmap]');
  const bestEl = root.querySelector('[data-autoclip-best]');
  const gridEl = root.querySelector('[data-autoclip-grid]');
  const emptyEl = root.querySelector('[data-autoclip-empty]');
  const emptyTitle = root.querySelector('[data-empty-title]');
  const emptyCopy = root.querySelector('[data-empty-copy]');
  const countEl = root.querySelector('[data-autoclip-count]');
  const searchInput = root.querySelector('[data-autoclip-search]');
  const sortSelect = root.querySelector('[data-autoclip-sort]');

  const sortedBest = () => clips
    .filter((item) => Number(item.confidence) >= 4)
    .sort((a, b) => (Number(b.confidence) - Number(a.confidence)) || (new Date(b.createdAt) - new Date(a.createdAt)));

  const getFiltered = () => {
    let list = clips.slice();
    if (filter === 'best') list = list.filter((item) => Number(item.confidence) >= 4);
    else if (filter === 'favorites') list = list.filter((item) => item.favorite);
    else if (filter === 'manual') list = list.filter((item) => item.trigger === 'manual' || item.trigger === 'custom');
    else if (filter !== 'all') list = list.filter((item) => item.trigger === filter);
    if (range) {
      list = list.filter((item) => {
        const time = new Date(item.createdAt).getTime();
        return time >= range.start && time < range.end;
      });
    }
    if (query) {
      const q = query.toLowerCase();
      list = list.filter((item) => [
        item.title,
        item.game,
        item.eventLabel,
        autoTriggerLabel(item.trigger),
        ...(item.tags || [])
      ].join(' ').toLowerCase().includes(q));
    }
    const sorters = {
      newest: (a, b) => new Date(b.createdAt) - new Date(a.createdAt),
      oldest: (a, b) => new Date(a.createdAt) - new Date(b.createdAt),
      confidence: (a, b) => Number(b.confidence) - Number(a.confidence),
      longest: (a, b) => Number(b.durationMs) - Number(a.durationMs)
    };
    return list.sort(sorters[sort] || sorters.newest);
  };

  const paintStats = () => {
    const totalMs = clips.reduce((sum, item) => sum + (Number(item.durationMs) || 0), 0);
    const bytes = clips.reduce((sum, item) => sum + (Number(item.bytes) || 0), 0);
    const best = clips.filter((item) => Number(item.confidence) >= 4).length;
    const favorites = clips.filter((item) => item.favorite).length;
    const last = clips.reduce((latest, item) => {
      const time = new Date(item.createdAt).getTime();
      return Number.isFinite(time) && time > latest ? time : latest;
    }, 0);
    statsEl.innerHTML = [
      statCard('Highlights', String(clips.length), last ? `Last saved ${timeAgo(new Date(last).toISOString())}` : 'Ready for the first mark', 'sparkle', 'gold'),
      statCard('Watch time', formatClipDuration(totalMs), clips.length ? `${clips.length} saved clip${clips.length === 1 ? '' : 's'}` : 'No clips yet', 'timer'),
      statCard('Local storage', formatBytes(bytes), 'Videos / SnapX Pro', 'hardDrive'),
      statCard('Best moments', String(best), favorites ? `${favorites} favorite${favorites === 1 ? '' : 's'}` : 'Confidence 4–5', 'starFill', 'green')
    ].join('');
  };

  const bucketRange = (mode, now) => {
    if (mode === '24h') {
      const start = new Date(now);
      start.setMinutes(0, 0, 0);
      start.setTime(start.getTime() - 23 * 3600 * 1000);
      return { start, step: 3600 * 1000, count: 24 };
    }
    const days = mode === '7d' ? 7 : 30;
    const start = dayStart(now);
    start.setTime(start.getTime() - (days - 1) * 86400 * 1000);
    return { start, step: 86400 * 1000, count: days };
  };

  const paintTimeline = () => {
    const now = new Date();
    const { start, step, count } = bucketRange(timelineMode, now);
    const buckets = Array.from({ length: count }, (_, index) => {
      const bucketStart = start.getTime() + index * step;
      return {
        start: bucketStart,
        end: bucketStart + step,
        count: clips.filter((item) => {
          const time = new Date(item.createdAt).getTime();
          return time >= bucketStart && time < bucketStart + step;
        }).length,
        date: new Date(bucketStart)
      };
    });
    const max = Math.max(1, ...buckets.map((bucket) => bucket.count));
    const active = (bucket) => range && range.start === bucket.start && range.end === bucket.end;
    timelineEl.innerHTML = `
      <div class="autoclip-timeline-bars">
        ${buckets.map((bucket) => {
          const height = bucket.count ? Math.max(10, Math.round((bucket.count / max) * 100)) : 3;
          const label = timelineMode === '24h'
            ? bucket.date.toLocaleTimeString([], { hour: 'numeric' })
            : bucket.date.toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' });
          return `
            <button class="autoclip-timeline-bar ${bucket.count ? 'has-clips' : ''} ${active(bucket) ? 'active' : ''}" type="button"
              data-bucket-start="${bucket.start}" data-bucket-end="${bucket.end}" data-bucket-label="${escapeHtml(label)}"
              title="${escapeHtml(`${label} · ${bucket.count} highlight${bucket.count === 1 ? '' : 's'}`)}">
              <i style="height:${height}%"></i>
              ${bucket.count ? `<b>${bucket.count}</b>` : ''}
            </button>
          `;
        }).join('')}
      </div>
      <div class="autoclip-timeline-axis">
        ${buckets.filter((_, index) => index % Math.max(1, Math.ceil(count / 5)) === 0).map((bucket) => `<span>${timelineMode === '24h' ? bucket.date.toLocaleTimeString([], { hour: 'numeric' }) : bucket.date.toLocaleDateString([], { month: 'short', day: 'numeric' })}</span>`).join('')}
      </div>
    `;
    const total = buckets.reduce((sum, bucket) => sum + bucket.count, 0);
    rangeCaption.textContent = range
      ? `${total} highlight${total === 1 ? '' : 's'} in ${range.label}`
      : `${total} highlight${total === 1 ? '' : 's'} in this window · click a bar to filter`;
    clearRangeBtn.hidden = !range;
  };

  const paintHeatmap = () => {
    const now = new Date();
    const today = dayStart(now);
    const days = Array.from({ length: 7 }, (_, index) => {
      const date = new Date(today);
      date.setTime(today.getTime() - (6 - index) * 86400 * 1000);
      return { date, hours: Array(24).fill(0) };
    });
    for (const item of clips) {
      const created = new Date(item.createdAt);
      if (Number.isNaN(created.getTime())) continue;
      const offset = Math.round((dayStart(created).getTime() - days[0].date.getTime()) / 86400000);
      if (offset < 0 || offset > 6) continue;
      days[offset].hours[created.getHours()] += 1;
    }
    const max = Math.max(1, ...days.flatMap((day) => day.hours));
    heatmapEl.innerHTML = `
      <div class="autoclip-heat-hours"><span></span>${[0, 6, 12, 18].map((hour) => `<span>${hour}:00</span>`).join('')}</div>
      ${days.map((day) => `
        <div class="autoclip-heat-row ${day.date.getTime() === today.getTime() ? 'today' : ''}">
          <span class="autoclip-heat-day">${day.date.toLocaleDateString([], { weekday: 'short' })}</span>
          <div class="autoclip-heat-cells">
            ${day.hours.map((count, hour) => `
              <i class="lvl-${count ? Math.max(1, Math.min(4, Math.ceil((count / max) * 4))) : 0}"
                title="${escapeHtml(`${day.date.toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' })} · ${hour}:00 · ${count} highlight${count === 1 ? '' : 's'}`)}"></i>
            `).join('')}
          </div>
        </div>
      `).join('')}
    `;
  };

  const paintBest = () => {
    const best = sortedBest();
    if (!best.length) {
      bestEl.innerHTML = `<div class="autoclip-rail-empty">${icon('star', 18)}<b>No best moments yet</b><span>Highlights rated 4–5 stars land here automatically.</span></div>`;
      return;
    }
    bestEl.innerHTML = best.slice(0, 4).map((item) => `
      <button class="autoclip-best-row" data-best-id="${escapeHtml(item.id)}" type="button">
        <span class="autoclip-best-thumb">${thumbMarkup(item, 'sm')}</span>
        <span class="autoclip-best-copy">
          <b>${escapeHtml(item.title)}</b>
          <small>${starsMarkup(item.confidence)} ${formatClipDuration(item.durationMs)}</small>
        </span>
        ${icon('play', 12)}
      </button>
    `).join('');
  };

  const paintResults = () => {
    const list = getFiltered();
    const total = clips.length;
    gridEl.classList.toggle('is-list', view === 'list');
    gridEl.innerHTML = view === 'list'
      ? list.map((item) => clipRow(item)).join('')
      : list.map((item) => clipCard(item)).join('');
    emptyEl.hidden = list.length > 0;
    if (!list.length) {
      if (!total) {
        emptyTitle.textContent = 'No highlights yet';
        emptyCopy.textContent = 'Start the AutoClip watcher and play normally. Audio spikes, loud reactions, and manual marks become clips automatically.';
      } else {
        emptyTitle.textContent = 'No highlights match that filter';
        emptyCopy.textContent = 'Try another keyword, clear the selected window, or switch back to all highlights.';
      }
    }
    countEl.textContent = `${list.length} of ${total} highlight${total === 1 ? '' : 's'}${range ? ` · ${range.label}` : ''}`;
    root.querySelectorAll('[data-autoclip-filter]').forEach((button) => button.classList.toggle('active', button.dataset.autoclipFilter === filter));
    root.querySelectorAll('[data-autoclip-viewmode]').forEach((button) => button.classList.toggle('active', button.dataset.autoclipViewmode === view));
    sortSelect.value = sort;
  };

  const paintAll = () => {
    paintStats();
    paintTimeline();
    paintHeatmap();
    paintBest();
    paintResults();
  };

  const replaceItem = (updated) => {
    clips = clips.map((item) => (item.id === updated.id ? updated : item));
    state.autoclips = clips;
    paintAll();
  };

  const removeItem = (id) => {
    clips = clips.filter((item) => item.id !== id);
    state.autoclips = clips;
    paintAll();
  };

  const openDetail = (id) => {
    const item = clips.find((entry) => entry.id === id);
    if (!item) return;
    openDetailModal(item, () => {
      window.snapx.autoclip.list().then((list) => {
        clips = list || [];
        state.autoclips = clips;
        paintAll();
      }).catch(() => {});
    });
  };

  const refreshClips = async () => {
    if (!window.snapx?.autoclip?.list) return;
    try {
      clips = await window.snapx.autoclip.list();
      state.autoclips = clips;
      paintAll();
    } catch {
      /* keep the current library */
    }
  };

  root.querySelectorAll('[data-autoclip-start]').forEach((button) => {
    button.addEventListener('click', () => ctx.openRecorder('auto'));
  });
  root.querySelector('[data-autoclip-folder]')?.addEventListener('click', () => {
    const folder = state.info?.paths?.recordings;
    if (!folder) {
      toast('Recordings folder is not available', { type: 'error' });
      return;
    }
    window.snapx.app.openPath(folder);
  });

  root.querySelector('[data-timeline-range]')?.addEventListener('click', (event) => {
    const button = event.target.closest('[data-range-mode]');
    if (!button) return;
    timelineMode = button.dataset.rangeMode;
    range = null;
    root.querySelectorAll('[data-range-mode]').forEach((entry) => entry.classList.toggle('active', entry === button));
    paintTimeline();
    paintResults();
  });
  timelineEl.addEventListener('click', (event) => {
    const button = event.target.closest('[data-bucket-start]');
    if (!button) return;
    const start = Number(button.dataset.bucketStart);
    const end = Number(button.dataset.bucketEnd);
    if (range && range.start === start && range.end === end) {
      range = null;
    } else {
      range = { start, end, label: button.dataset.bucketLabel };
    }
    paintTimeline();
    paintResults();
  });
  clearRangeBtn.addEventListener('click', () => {
    range = null;
    paintTimeline();
    paintResults();
  });

  searchInput.addEventListener('input', debounce(() => {
    query = searchInput.value.trim();
    paintResults();
  }, 160));
  sortSelect.addEventListener('change', () => {
    sort = sortSelect.value;
    paintResults();
  });
  root.querySelectorAll('[data-autoclip-filter]').forEach((button) => {
    button.addEventListener('click', () => {
      filter = button.dataset.autoclipFilter;
      paintResults();
    });
  });
  root.querySelectorAll('[data-autoclip-viewmode]').forEach((button) => {
    button.addEventListener('click', () => {
      view = button.dataset.autoclipViewmode === 'list' ? 'list' : 'grid';
      localStorage.setItem('snapx.autoclipView', view);
      paintResults();
    });
  });
  root.querySelector('[data-autoclip-clear]')?.addEventListener('click', () => {
    query = '';
    filter = 'all';
    range = null;
    searchInput.value = '';
    paintTimeline();
    paintResults();
  });

  const onCardClick = (event) => {
    const favorite = event.target.closest('[data-autoclip-favorite]');
    if (favorite) {
      event.stopPropagation();
      const card = favorite.closest('[data-autoclip-id]');
      const item = clips.find((entry) => entry.id === card?.dataset.autoclipId);
      if (!item) return;
      window.snapx.autoclip.update(item.id, { favorite: !item.favorite })
        .then((updated) => replaceItem(updated))
        .catch((error) => toast(error.message || 'Could not update that highlight', { type: 'error' }));
      return;
    }
    const reveal = event.target.closest('[data-autoclip-reveal]');
    if (reveal) {
      event.stopPropagation();
      const card = reveal.closest('[data-autoclip-id]');
      if (card) window.snapx.autoclip.reveal(card.dataset.autoclipId).catch(() => {});
      return;
    }
    const card = event.target.closest('[data-autoclip-id]');
    if (card) openDetail(card.dataset.autoclipId);
  };
  gridEl.addEventListener('click', onCardClick);
  gridEl.addEventListener('keydown', (event) => {
    if (event.key !== 'Enter' && event.key !== ' ') return;
    const card = event.target.closest('[data-autoclip-id]');
    if (!card || event.target.closest('button')) return;
    event.preventDefault();
    openDetail(card.dataset.autoclipId);
  });

  bestEl.addEventListener('click', (event) => {
    const row = event.target.closest('[data-best-id]');
    if (row) openDetail(row.dataset.bestId);
  });
  root.querySelector('[data-best-play]')?.addEventListener('click', () => openPlaylistModal(sortedBest()));

  const onSaved = () => { refreshClips(); };
  window.addEventListener('snapx:autoclip-saved', onSaved);
  ctx.onCleanup?.(() => {
    window.removeEventListener('snapx:autoclip-saved', onSaved);
  });

  paintAll();
}
