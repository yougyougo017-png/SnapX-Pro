'use strict';

const MAX_PIXELS = 60_000_000;

const sourceEl = document.querySelector('[data-scroll-source]');
const thumbEl = document.querySelector('[data-scroll-thumb]');
const thumbEmpty = document.querySelector('[data-scroll-thumb-empty]');
const framesEl = document.querySelector('[data-scroll-frames]');
const heightEl = document.querySelector('[data-scroll-height]');
const liveEl = document.querySelector('[data-scroll-live]');
const hintEl = document.querySelector('[data-scroll-hint]');
const autoBtn = document.querySelector('[data-scroll-auto]');
const autoLabel = document.querySelector('[data-scroll-auto-label]');
const grabBtn = document.querySelector('[data-scroll-grab]');
const finishBtn = document.querySelector('[data-scroll-finish]');
const cancelBtn = document.querySelector('[data-scroll-cancel]');
const closeBtn = document.querySelector('[data-scroll-close]');

const config = {
  sourceName: 'Selected window',
  frameLimit: 30,
  maxHeight: 20000
};

let frames = [];
let totalHeight = 0;
let auto = true;
let autoTimer = null;
let busy = false;
let saved = false;

function setLive(label, tone = '') {
  liveEl.textContent = label;
  liveEl.className = `scroll-live ${tone}`.trim();
}

function setHint(text, tone = '') {
  hintEl.textContent = text;
  hintEl.className = `scroll-hint ${tone}`.trim();
}

function updateStats() {
  framesEl.textContent = String(frames.length);
  heightEl.textContent = totalHeight.toLocaleString();
}

function updateButtons() {
  const atLimit = totalHeight >= config.maxHeight || frames.length >= config.frameLimit;
  grabBtn.disabled = busy || saved || atLimit;
  finishBtn.disabled = busy || saved || frames.length < 2;
  autoBtn.disabled = saved || atLimit;
  cancelBtn.disabled = busy && saved;
}

function stopAuto() {
  if (autoTimer) clearTimeout(autoTimer);
  autoTimer = null;
}

function scheduleAuto(delay = 1400) {
  stopAuto();
  if (!auto || saved) return;
  autoTimer = setTimeout(async () => {
    await grabFrame();
    scheduleAuto(1400);
  }, delay);
}

function setAuto(next) {
  auto = Boolean(next);
  autoBtn.classList.toggle('on', auto);
  autoBtn.setAttribute('aria-pressed', String(auto));
  autoLabel.textContent = auto ? 'Auto on' : 'Auto off';
  if (auto) scheduleAuto(900);
  else stopAuto();
}

function loadImage(src) {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error('Could not read a captured frame.'));
    image.src = src;
  });
}

function buildRowHashes(image) {
  const sampleWidth = 320;
  const height = Math.max(1, image.naturalHeight);
  const canvas = document.createElement('canvas');
  canvas.width = sampleWidth;
  canvas.height = height;
  const context = canvas.getContext('2d', { willReadFrequently: true });
  context.drawImage(image, 0, 0, sampleWidth, height);
  const data = context.getImageData(0, 0, sampleWidth, height).data;
  const cols = 48;
  const rows = new Uint8Array(height * cols * 3);
  const weights = new Float32Array(height);
  const usableWidth = Math.max(8, Math.floor(sampleWidth * 0.95));
  for (let y = 0; y < height; y += 1) {
    for (let i = 0; i < cols; i += 1) {
      const x = Math.min(usableWidth - 1, Math.floor((i + 0.5) * usableWidth / cols));
      const p = (y * sampleWidth + x) * 4;
      const offset = (y * cols + i) * 3;
      rows[offset] = data[p];
      rows[offset + 1] = data[p + 1];
      rows[offset + 2] = data[p + 2];
    }
    const stride = cols * 3;
    const base = y * stride;
    let mean = 0;
    for (let i = 0; i < stride; i += 1) mean += rows[base + i];
    mean /= stride;
    let variance = 0;
    for (let i = 0; i < stride; i += 1) {
      const delta = rows[base + i] - mean;
      variance += delta * delta;
    }
    variance /= stride;
    weights[y] = Math.min(1, Math.sqrt(variance) / 26);
  }
  return { width: sampleWidth, height, cols, rows, weights };
}

function rowDifference(a, b, yA, yB) {
  const stride = a.cols * 3;
  const rowA = yA * stride;
  const rowB = yB * stride;
  let total = 0;
  for (let i = 0; i < stride; i += 1) {
    total += Math.abs(a.rows[rowA + i] - b.rows[rowB + i]);
  }
  return total / stride;
}

function rowMatchRatio(prev, next, dy, step = 1) {
  const height = Math.min(prev.height, next.height);
  const startBase = Math.max(0, dy);
  const endY = Math.min(height, next.height + dy);
  const overlapLength = Math.max(0, endY - startBase);
  const topMargin = Math.min(Math.round(height * 0.10), Math.round(overlapLength * 0.2));
  let startY = startBase + topMargin;
  if (startY >= endY - 8) startY = startBase;
  let weightSum = 0;
  let matchSum = 0;
  for (let y = startY; y < endY; y += step) {
    const weight = Math.max(0.05, (prev.weights[y] + next.weights[y - dy]) / 2);
    weightSum += weight;
    if (rowDifference(prev, next, y, y - dy) < 20) matchSum += weight;
  }
  return weightSum ? matchSum / weightSum : 0;
}

function findRowOffset(prev, next) {
  const height = Math.min(prev.height, next.height);
  const minOverlap = Math.max(24, Math.round(height * 0.18));
  const maxDy = height - minOverlap;
  const minDy = -maxDy;
  const step = Math.max(1, Math.round(height / 240));
  let best = { dy: 0, ratio: 0 };
  const top = [];
  for (let dy = minDy; dy <= maxDy; dy += 1) {
    const ratio = rowMatchRatio(prev, next, dy, step);
    if (ratio > best.ratio + 0.01
      || (Math.abs(ratio - best.ratio) <= 0.01 && dy > 0 && dy > best.dy)) {
      best = { dy, ratio };
    }
    if (ratio > 0.25) {
      top.push({ dy, ratio });
      top.sort((a, b) => b.ratio - a.ratio);
      if (top.length > 6) top.length = 6;
    }
  }
  best.top = top;
  return best;
}

function refineRowOffset(prev, next, approx) {
  const height = Math.min(prev.height, next.height);
  const minOverlap = Math.max(24, Math.round(height * 0.18));
  const start = Math.max(-(height - minOverlap), approx - 8);
  const end = Math.min(height - minOverlap, approx + 8);
  let best = { dy: approx, ratio: 0 };
  for (let dy = start; dy <= end; dy += 1) {
    const ratio = rowMatchRatio(prev, next, dy, 1);
    if (ratio > best.ratio + 0.001) best = { dy, ratio };
  }
  return best;
}

function analyze(prev, next) {
  const coarse = findRowOffset(prev.rowHashes, next.rowHashes);
  const top = coarse.top || [coarse];
  if (coarse.ratio < 0.35) {
    return { dy: 0, noOverlap: true, score: coarse.ratio, candidates: top };
  }
  if (coarse.dy <= 0) {
    return { skip: true, reason: coarse.dy < 0 ? 'backward' : 'same', score: coarse.ratio, candidates: top };
  }
  const refined = refineRowOffset(prev.rowHashes, next.rowHashes, coarse.dy);
  if (refined.ratio < 0.35) {
    return { dy: 0, noOverlap: true, score: refined.ratio, candidates: top };
  }
  if (refined.dy <= 0) {
    return {
      skip: true,
      reason: refined.dy < 0 ? 'backward' : 'same',
      score: refined.ratio,
      candidates: top
    };
  }
  return { dy: refined.dy, score: refined.ratio, candidates: top };
}

async function grabFrame() {
  if (busy || saved) return;
  if (totalHeight >= config.maxHeight) {
    setHint('Height limit reached. Finish to stitch your capture.', 'warn');
    stopAuto();
    return;
  }
  busy = true;
  updateButtons();
  setLive('Capturing', 'busy');
  try {
    const shot = await window.snapxScroll.frame();
    const image = await loadImage(shot.dataUrl);
    const frame = {
      dataUrl: shot.dataUrl,
      width: image.naturalWidth || shot.width,
      height: image.naturalHeight || shot.height,
      rowHashes: buildRowHashes(image)
    };
    if (!frames.length) {
      frames.push({ ...frame, dy: 0 });
      totalHeight = frame.height;
      setHint('First frame captured. Scroll the window down slowly.');
      setLive('Captured', 'ok');
    } else {
      const decision = await analyze(frames[frames.length - 1], frame);
      if (!decision.skip && !decision.noOverlap && decision.dy <= 0) {
        decision.skip = true;
        decision.reason = decision.dy < 0 ? 'backward' : 'same';
      }
      window.__lastScrollAnalysis = { decision, frameCount: frames.length + 1, at: Date.now() };
      if (decision.skip) {
        if (decision.reason === 'backward') {
          setLive('Skipped', 'warn');
          setHint('That area is already captured. Scroll down from where you left off.', 'warn');
        } else {
          setLive('No change', '');
          setHint('No new content yet. Scroll the target window a little more.');
        }
      } else {
        const noOverlap = Boolean(decision.noOverlap);
        const dy = noOverlap ? 0 : decision.dy;
        frames.push({ ...frame, dy, noOverlap });
        const added = noOverlap
          ? Math.max(1, frame.height - Math.round(frame.height * 0.1))
          : dy;
        totalHeight += added;
        if (noOverlap) {
          setLive('No overlap', 'warn');
          setHint('No overlap detected. Appended a new section — scroll slower for a seamless stitch.', 'warn');
        } else {
          setLive('Captured', 'ok');
          setHint(`Matched ${frame.height - dy} px overlap. Keep scrolling, then finish.`);
        }
      }
    }
    thumbEl.src = shot.dataUrl;
    thumbEl.hidden = false;
    thumbEmpty.style.display = 'none';
    updateStats();
    if (frames.length >= config.frameLimit) {
      setHint('Frame limit reached. Finish to stitch your capture.', 'warn');
      stopAuto();
    }
    if (totalHeight >= config.maxHeight) {
      setHint('Height limit reached. Finish to stitch your capture.', 'warn');
      stopAuto();
    }
  } catch (error) {
    setLive('Error', 'error');
    setHint(error.message || 'Could not capture the window. Keep it visible and try again.', 'error');
  } finally {
    busy = false;
    updateButtons();
  }
}

async function finishStitch() {
  if (saved || busy) return;
  if (frames.length < 2) {
    setLive('Need more', 'warn');
    setHint('Capture at least two frames before stitching.', 'error');
    return;
  }
  stopAuto();
  saved = true;
  busy = true;
  updateButtons();
  setLive('Stitching', 'busy');
  setHint('Building your long screenshot…');
  try {
    const width = frames[0].width;
    const height = Math.min(totalHeight, config.maxHeight);
    const scale = Math.min(1, Math.sqrt(MAX_PIXELS / Math.max(1, width * height)));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(width * scale));
    canvas.height = Math.max(1, Math.round(height * scale));
    const context = canvas.getContext('2d');
    let y = 0;
    for (const frame of frames) {
      const image = await loadImage(frame.dataUrl);
      const cropTop = frame.noOverlap
        ? Math.round(frame.height * 0.1)
        : (frame.dy > 0 ? frame.height - frame.dy : 0);
      const sourceHeight = Math.max(1, frame.height - cropTop);
      const destY = Math.round(y * scale);
      if (destY >= canvas.height) break;
      const destHeight = Math.min(Math.round(sourceHeight * scale), canvas.height - destY);
      context.drawImage(
        image,
        0,
        cropTop,
        frame.width,
        sourceHeight,
        0,
        destY,
        canvas.width,
        destHeight
      );
      y += sourceHeight;
    }
    const finalHeight = Math.min(canvas.height, Math.round(y * scale));
    const dataUrl = canvas.toDataURL('image/png');
    await window.snapxScroll.save({
      dataUrl,
      width: canvas.width,
      height: finalHeight,
      title: `${config.sourceName} — scrolling capture`,
      frames: frames.length
    });
  } catch (error) {
    saved = false;
    busy = false;
    updateButtons();
    setLive('Error', 'error');
    setHint(error.message || 'Could not stitch the capture. Try fewer frames.', 'error');
  }
}

function cancel() {
  stopAuto();
  window.snapxScroll.cancel();
}

autoBtn.addEventListener('click', () => setAuto(!auto));
grabBtn.addEventListener('click', () => grabFrame());
finishBtn.addEventListener('click', () => finishStitch());
cancelBtn.addEventListener('click', cancel);
closeBtn.addEventListener('click', cancel);
document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape') {
    event.preventDefault();
    cancel();
  }
  if (event.key === 'Enter' && !finishBtn.disabled) {
    event.preventDefault();
    finishStitch();
  }
});

if (!window.snapxScroll) {
  setLive('Unavailable', 'error');
  setHint('The scrolling capture bridge did not load.', 'error');
} else {
  window.snapxScroll.onInit((payload = {}) => {
    config.sourceName = payload.sourceName || 'Selected window';
    config.frameLimit = Math.max(2, Number(payload.frameLimit) || 30);
    config.maxHeight = Math.max(600, Number(payload.maxHeight) || 20000);
    sourceEl.textContent = config.sourceName;
    setHint('Scroll the target window down slowly. SnapX captures overlapping frames automatically.');
    setLive('Ready');
    updateStats();
    updateButtons();
    setAuto(true);
  });
}
