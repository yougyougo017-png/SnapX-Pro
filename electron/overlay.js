(() => {
  const $ = (selector) => document.querySelector(selector);
  const shotEl = $('#shot');
  const shadeEl = $('#shade');
  const selectionEl = $('#selection');
  const dimsEl = $('#dims');
  const crosshairEl = $('#crosshair');
  const crosshairLabel = $('#crosshairLabel');
  const lensEl = $('#lens');
  const lassoLayer = $('#lassoLayer');
  const lassoPath = $('#lassoPath');
  const maskPath = $('#maskPath');
  const captureBtn = $('#captureBtn');
  const cancelBtn = $('#cancelBtn');
  const modeTitle = $('#modeTitle');
  const monitorLabel = $('#monitorLabel');
  const hintText = $('#hintText');
  const toastEl = $('#toast');
  const rulerHud = $('#rulerHud');
  const rulerSize = $('#rulerSize');
  const rulerExtra = $('#rulerExtra');
  const rulerCopyBtn = $('#rulerCopyBtn');
  const rulerCloseBtn = $('#rulerCloseBtn');
  const pickerHud = $('#pickerHud');
  const pickerSwatch = $('#pickerSwatch');
  const pickerHex = $('#pickerHex');
  const pickerFormats = $('#pickerFormats');
  const pickerCopyBtn = $('#pickerCopyBtn');
  const pickerCloseBtn = $('#pickerCloseBtn');

  const state = {
    mode: 'rect',
    imageWidth: 0,
    imageHeight: 0,
    start: null,
    dragging: false,
    rect: null,
    lassoPoints: [],
    lassoBounds: null,
    ready: false,
    mouseX: 0,
    mouseY: 0,
    pickerColor: null
  };

  let toastTimer = null;
  let pixelCanvas = null;
  let pixelContext = null;
  let finalizing = false;
  let confirmWatchdog = null;

  function toast(message) {
    toastEl.textContent = message;
    toastEl.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toastEl.classList.remove('show'), 1600);
  }

  function viewportScale() {
    return {
      x: state.imageWidth / Math.max(1, window.innerWidth),
      y: state.imageHeight / Math.max(1, window.innerHeight)
    };
  }

  function isToolMode() {
    return state.mode === 'ruler' || state.mode === 'picker';
  }

  function preparePixelCanvas() {
    if (!shotEl.complete || !shotEl.naturalWidth) return false;
    pixelCanvas = document.createElement('canvas');
    pixelCanvas.width = shotEl.naturalWidth;
    pixelCanvas.height = shotEl.naturalHeight;
    pixelContext = pixelCanvas.getContext('2d', { willReadFrequently: true });
    pixelContext.drawImage(shotEl, 0, 0);
    return true;
  }

  function colorAt(x, y) {
    if (!pixelContext) return null;
    const naturalX = Math.max(0, Math.min(pixelCanvas.width - 1, Math.floor((x / Math.max(1, window.innerWidth)) * pixelCanvas.width)));
    const naturalY = Math.max(0, Math.min(pixelCanvas.height - 1, Math.floor((y / Math.max(1, window.innerHeight)) * pixelCanvas.height)));
    let data;
    try {
      data = pixelContext.getImageData(naturalX, naturalY, 1, 1).data;
    } catch {
      return null;
    }
    const r = data[0];
    const g = data[1];
    const b = data[2];
    const hex = `#${[r, g, b].map((channel) => channel.toString(16).padStart(2, '0')).join('').toUpperCase()}`;
    const max = Math.max(r, g, b) / 255;
    const min = Math.min(r, g, b) / 255;
    const delta = max - min;
    let hue = 0;
    if (delta) {
      if (max === r / 255) hue = ((g - b) / 255 / delta) % 6;
      else if (max === g / 255) hue = (b - r) / 255 / delta + 2;
      else hue = (r - g) / 255 / delta + 4;
      hue = Math.round(hue * 60);
      if (hue < 0) hue += 360;
    }
    const lightness = (max + min) / 2;
    const saturation = delta === 0 ? 0 : delta / (1 - Math.abs(2 * lightness - 1));
    return {
      hex,
      rgb: { r, g, b },
      hsl: { h: hue, s: Math.round(saturation * 100), l: Math.round(lightness * 100) },
      point: { x: naturalX, y: naturalY }
    };
  }

  function updatePickerReadout(x, y) {
    if (state.mode !== 'picker') return;
    const color = colorAt(x, y);
    if (!color) return;
    state.pickerColor = color;
    pickerHud.classList.remove('hidden');
    pickerSwatch.style.background = color.hex;
    pickerHex.textContent = color.hex;
    pickerFormats.textContent = `rgb(${color.rgb.r}, ${color.rgb.g}, ${color.rgb.b}) · hsl(${color.hsl.h}, ${color.hsl.s}%, ${color.hsl.l}%)`;
  }

  function updateRulerReadout(rect = state.rect) {
    if (state.mode !== 'ruler') return;
    if (!rect) {
      rulerHud.classList.add('hidden');
      return;
    }
    const scale = viewportScale();
    const width = Math.max(0, Math.round(rect.width * scale.x));
    const height = Math.max(0, Math.round(rect.height * scale.y));
    const diagonal = Math.round(Math.hypot(width, height));
    const area = width * height;
    rulerHud.classList.remove('hidden');
    rulerSize.textContent = `${width} × ${height} px`;
    rulerExtra.textContent = `Diagonal ${diagonal} px · area ${area.toLocaleString()} px²`;
  }

  function currentRulerResult() {
    if (!state.rect) return null;
    const scale = viewportScale();
    const width = Math.max(0, Math.round(state.rect.width * scale.x));
    const height = Math.max(0, Math.round(state.rect.height * scale.y));
    if (width < 1 || height < 1) return null;
    const diagonal = Math.round(Math.hypot(width, height));
    return {
      tool: 'ruler',
      width,
      height,
      diagonal,
      area: width * height,
      x: Math.round(state.rect.x * scale.x),
      y: Math.round(state.rect.y * scale.y),
      displayWidth: state.imageWidth,
      displayHeight: state.imageHeight,
      summary: `${width} × ${height} px · diagonal ${diagonal} px · area ${(width * height).toLocaleString()} px²`
    };
  }

  function finalizeRuler() {
    const result = currentRulerResult();
    if (!result) {
      toast('Drag to measure an area first');
      return;
    }
    document.body.classList.add('capturing');
    window.snapxOverlay.toolResult(result);
  }

  function finalizePicker() {
    const color = state.pickerColor || colorAt(state.mouseX, state.mouseY);
    if (!color) {
      toast('Move over the desktop to sample a color');
      return;
    }
    document.body.classList.add('capturing');
    window.snapxOverlay.toolResult({ tool: 'picker', color });
  }


  function clamp(value, min, max) {
    return Math.max(min, Math.min(max, value));
  }

  function pointerPosition(event) {
    return {
      x: clamp(event.clientX, 0, window.innerWidth),
      y: clamp(event.clientY, 0, window.innerHeight)
    };
  }

  function updateCrosshair(x, y) {
    crosshairEl.querySelector('.line.v').style.left = `${x}px`;
    crosshairEl.querySelector('.line.h').style.top = `${y}px`;
    const scale = viewportScale();
    crosshairLabel.textContent = `${Math.round(x * scale.x)}, ${Math.round(y * scale.y)}`;
    crosshairLabel.style.left = `${x}px`;
    crosshairLabel.style.top = `${y}px`;
    if (x > window.innerWidth - 100) crosshairLabel.style.transform = 'translate(calc(-100% - 14px), 14px)';
    else crosshairLabel.style.transform = 'translate(14px, 14px)';
  }

  function updateLens(x, y) {
    if (state.dragging || state.ready) {
      lensEl.classList.remove('visible');
      return;
    }
    const zoom = 8;
    const lensSize = 158;
    const margin = 28;
    let lensX = x + margin;
    let lensY = y + margin;
    if (lensX + lensSize > window.innerWidth - 12) lensX = x - lensSize - margin;
    if (lensY + lensSize > window.innerHeight - 12) lensY = y - lensSize - margin;
    lensEl.style.left = `${clamp(lensX, 12, window.innerWidth - lensSize - 12)}px`;
    lensEl.style.top = `${clamp(lensY, 12, window.innerHeight - lensSize - 12)}px`;
    lensEl.style.backgroundSize = `${window.innerWidth * zoom}px ${window.innerHeight * zoom}px`;
    lensEl.style.backgroundPosition = `${-(x * zoom - lensSize / 2)}px ${-(y * zoom - lensSize / 2)}px`;
    lensEl.classList.add('visible');
  }

  function updateRectFromPoints(start, end, constrain) {
    let dx = end.x - start.x;
    let dy = end.y - start.y;
    if (constrain) {
      const size = Math.max(Math.abs(dx), Math.abs(dy));
      dx = Math.sign(dx || 1) * size;
      dy = Math.sign(dy || 1) * size;
    }
    let left = start.x;
    let top = start.y;
    let width = dx;
    let height = dy;
    if (width < 0) {
      left = start.x + width;
      width = Math.abs(width);
    }
    if (height < 0) {
      top = start.y + height;
      height = Math.abs(height);
    }
    left = clamp(left, 0, window.innerWidth - 1);
    top = clamp(top, 0, window.innerHeight - 1);
    width = clamp(width, 1, window.innerWidth - left);
    height = clamp(height, 1, window.innerHeight - top);
    return { x: left, y: top, width, height };
  }

  function drawRect(rect) {
    state.rect = rect;
    selectionEl.classList.remove('hidden');
    selectionEl.style.left = `${rect.x}px`;
    selectionEl.style.top = `${rect.y}px`;
    selectionEl.style.width = `${rect.width}px`;
    selectionEl.style.height = `${rect.height}px`;
    const scale = viewportScale();
    const w = Math.round(rect.width * scale.x);
    const h = Math.round(rect.height * scale.y);
    dimsEl.textContent = `${w} × ${h}`;
    dimsEl.classList.toggle('flip', rect.y < 46);
    if (state.mode === 'ruler') updateRulerReadout(rect);
  }

  function resetSelection() {
    state.dragging = false;
    state.rect = null;
    state.lassoPoints = [];
    state.lassoBounds = null;
    state.ready = false;
    selectionEl.classList.add('hidden');
    lassoLayer.classList.add('hidden');
    shadeEl.classList.remove('off');
    captureBtn.disabled = state.mode !== 'picker';
    crosshairEl.classList.remove('hidden');
    document.body.classList.remove('dragging');
    rulerHud.classList.add('hidden');
    if (state.mode !== 'picker') pickerHud.classList.add('hidden');
    hintText.textContent = state.mode === 'lasso'
      ? 'Draw around any shape to capture it'
      : state.mode === 'ruler'
        ? 'Drag anywhere to measure an area'
        : state.mode === 'picker'
          ? 'Move over any pixel, then click to copy its color'
          : 'Drag anywhere to capture a region';
  }

  function beginRect(event) {
    state.dragging = true;
    state.start = pointerPosition(event);
    state.ready = false;
    captureBtn.disabled = true;
    shadeEl.classList.add('off');
    selectionEl.classList.remove('hidden');
    lassoLayer.classList.add('hidden');
    document.body.classList.add('dragging');
    crosshairEl.classList.add('hidden');
    lensEl.classList.remove('visible');
    drawRect({ x: state.start.x, y: state.start.y, width: 1, height: 1 });
  }

  function beginLasso(event) {
    state.dragging = true;
    state.ready = false;
    state.start = pointerPosition(event);
    state.lassoPoints = [state.start];
    state.lassoBounds = null;
    state.rect = null;
    captureBtn.disabled = true;
    shadeEl.classList.add('off');
    selectionEl.classList.add('hidden');
    lassoLayer.classList.remove('hidden');
    document.body.classList.add('dragging');
    crosshairEl.classList.add('hidden');
    lensEl.classList.remove('visible');
    updateLassoPath();
  }

  function updateLassoPath() {
    if (!state.lassoPoints.length) return;
    const d = state.lassoPoints.map((point, index) => `${index === 0 ? 'M' : 'L'}${point.x.toFixed(1)} ${point.y.toFixed(1)}`).join(' ');
    lassoPath.setAttribute('d', `${d}${state.dragging ? '' : ' Z'}`);
    maskPath.setAttribute('d', `${d} Z`);
  }

  function finishRect() {
    state.dragging = false;
    document.body.classList.remove('dragging');
    if (!state.rect || state.rect.width < 4 || state.rect.height < 4) {
      resetSelection();
      toast('Drag a little further to select an area');
      return;
    }
    state.ready = true;
    captureBtn.disabled = false;
    crosshairEl.classList.add('hidden');
    lensEl.classList.remove('visible');
    const scale = viewportScale();
    if (state.mode === 'ruler') {
      updateRulerReadout();
      hintText.textContent = `${Math.round(state.rect.width * scale.x)} × ${Math.round(state.rect.height * scale.y)} px measured · press C to copy`;
      return;
    }
    hintText.textContent = `${Math.round(state.rect.width * scale.x)} × ${Math.round(state.rect.height * scale.y)} px selected`;
  }

  function finishLasso() {
    state.dragging = false;
    document.body.classList.remove('dragging');
    const points = state.lassoPoints;
    if (points.length < 4) {
      resetSelection();
      toast('Draw a larger shape to capture');
      return;
    }
    const xs = points.map((point) => point.x);
    const ys = points.map((point) => point.y);
    const bounds = {
      x: Math.min(...xs),
      y: Math.min(...ys),
      width: Math.max(...xs) - Math.min(...xs),
      height: Math.max(...ys) - Math.min(...ys)
    };
    if (bounds.width < 5 || bounds.height < 5) {
      resetSelection();
      toast('Draw a larger shape to capture');
      return;
    }
    state.lassoBounds = bounds;
    state.ready = true;
    updateLassoPath();
    captureBtn.disabled = false;
    crosshairEl.classList.add('hidden');
    lensEl.classList.remove('visible');
    const scale = viewportScale();
    hintText.textContent = `${Math.round(bounds.width * scale.x)} × ${Math.round(bounds.height * scale.y)} px lasso selected`;
  }

  function resetAfterFailedConfirm(message) {
    finalizing = false;
    clearTimeout(confirmWatchdog);
    confirmWatchdog = null;
    document.body.classList.remove('capturing');
    captureBtn.disabled = !state.ready;
    cancelBtn.disabled = false;
    toast(message);
  }

  function armConfirmWatchdog() {
    clearTimeout(confirmWatchdog);
    confirmWatchdog = setTimeout(() => {
      if (!finalizing) return;
      resetAfterFailedConfirm('Capture did not finish — press Capture again');
    }, 4000);
  }

  async function ensureShotReady() {
    const image = shotEl;
    if (image.complete && image.naturalWidth) return true;
    return new Promise((resolve) => {
      let settled = false;
      const finish = (ok) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        image.removeEventListener('load', onLoad);
        image.removeEventListener('error', onError);
        resolve(Boolean(ok) && image.complete && image.naturalWidth > 0);
      };
      const onLoad = () => finish(true);
      const onError = () => finish(false);
      const timer = setTimeout(() => finish(image.complete && image.naturalWidth > 0), 2500);
      image.addEventListener('load', onLoad);
      image.addEventListener('error', onError);
    });
  }

  async function finalizeCapture() {
    if (finalizing) return;
    if (state.mode === 'ruler') {
      finalizeRuler();
      return;
    }
    if (state.mode === 'picker') {
      finalizePicker();
      return;
    }
    if (!state.ready) return;
    finalizing = true;
    captureBtn.disabled = true;
    cancelBtn.disabled = true;
    try {
      if (!(await ensureShotReady())) {
        resetAfterFailedConfirm('The screenshot could not be prepared — try again');
        return;
      }
      if (!finalizing) return;
      const image = shotEl;
      const scaleX = image.naturalWidth / window.innerWidth;
      const scaleY = image.naturalHeight / window.innerHeight;
      const canvas = document.createElement('canvas');
      const context = canvas.getContext('2d');
      if (!context) {
        resetAfterFailedConfirm('This capture could not be rendered — try again');
        return;
      }
      let source;

      if (state.mode === 'lasso' && state.lassoBounds) {
        source = state.lassoBounds;
      } else {
        source = state.rect;
      }
      if (!source) {
        resetAfterFailedConfirm('Select an area first');
        return;
      }

      const sx = Math.max(0, Math.floor(source.x * scaleX));
      const sy = Math.max(0, Math.floor(source.y * scaleY));
      const sw = Math.max(1, Math.min(image.naturalWidth - sx, Math.round(source.width * scaleX)));
      const sh = Math.max(1, Math.min(image.naturalHeight - sy, Math.round(source.height * scaleY)));
      canvas.width = sw;
      canvas.height = sh;

      context.imageSmoothingEnabled = true;
      context.imageSmoothingQuality = 'high';

      if (state.mode === 'lasso' && state.lassoPoints.length > 2) {
        context.save();
        context.beginPath();
        state.lassoPoints.forEach((point, index) => {
          const px = point.x * scaleX - sx;
          const py = point.y * scaleY - sy;
          if (index === 0) context.moveTo(px, py);
          else context.lineTo(px, py);
        });
        context.closePath();
        context.clip();
        context.drawImage(image, -sx, -sy, image.naturalWidth, image.naturalHeight);
        context.restore();
      } else {
        context.drawImage(image, sx, sy, sw, sh, 0, 0, sw, sh);
      }

      let dataUrl;
      try {
        dataUrl = canvas.toDataURL('image/png');
      } catch {
        resetAfterFailedConfirm('This capture could not be saved — try again');
        return;
      }

      document.body.classList.add('capturing');
      toast('Capturing…');
      armConfirmWatchdog();
      setTimeout(() => {
        if (!finalizing) return;
        try {
          window.snapxOverlay.confirm({ dataUrl, width: sw, height: sh });
        } catch {
          resetAfterFailedConfirm('Capture did not finish — press Capture again');
        }
      }, 130);
    } catch (error) {
      resetAfterFailedConfirm(error?.message || 'Capture did not finish — press Capture again');
    }
  }

  function cancel() {
    clearTimeout(confirmWatchdog);
    confirmWatchdog = null;
    finalizing = false;
    if (state.dragging) {
      resetSelection();
      return;
    }
    window.snapxOverlay.cancel();
  }

  function nudgeSelection(dx, dy) {
    if (!state.ready) return;
    if (state.mode === 'lasso') {
      state.lassoPoints = state.lassoPoints.map((point) => ({
        x: clamp(point.x + dx, 0, window.innerWidth),
        y: clamp(point.y + dy, 0, window.innerHeight)
      }));
      state.lassoBounds = {
        x: Math.min(...state.lassoPoints.map((point) => point.x)),
        y: Math.min(...state.lassoPoints.map((point) => point.y)),
        width: 0,
        height: 0
      };
      const xs = state.lassoPoints.map((point) => point.x);
      const ys = state.lassoPoints.map((point) => point.y);
      state.lassoBounds.width = Math.max(...xs) - Math.min(...xs);
      state.lassoBounds.height = Math.max(...ys) - Math.min(...ys);
      updateLassoPath();
      return;
    }
    if (!state.rect) return;
    const scale = viewportScale();
    drawRect({
      x: clamp(state.rect.x + dx, 0, window.innerWidth - state.rect.width),
      y: clamp(state.rect.y + dy, 0, window.innerHeight - state.rect.height),
      width: state.rect.width,
      height: state.rect.height
    });
    hintText.textContent = `${Math.round(state.rect.width * scale.x)} × ${Math.round(state.rect.height * scale.y)} px selected`;
  }

  window.snapxOverlay.onInit((payload) => {
    const requested = payload.mode === 'lasso' ? 'lasso' : payload.mode === 'ruler' ? 'ruler' : payload.mode === 'picker' ? 'picker' : 'rect';
    state.mode = requested;
    state.imageWidth = payload.width;
    state.imageHeight = payload.height;
    modeTitle.textContent = requested === 'lasso' ? 'Lasso capture' : requested === 'ruler' ? 'Screen ruler' : requested === 'picker' ? 'Color picker' : 'Region capture';
    monitorLabel.textContent = payload.displayLabel || 'Display';
    document.body.classList.toggle('lasso-mode', requested === 'lasso');
    document.body.classList.toggle('ruler-mode', requested === 'ruler');
    document.body.classList.toggle('picker-mode', requested === 'picker');
    document.body.classList.toggle('tool-mode', requested === 'ruler' || requested === 'picker');
    if (requested === 'lasso') {
      hintText.textContent = 'Draw around any shape to capture it';
      document.querySelector('.hud-hint').innerHTML = '<kbd>ESC</kbd> to cancel <span></span><kbd>ENTER</kbd> to capture';
    } else if (requested === 'ruler') {
      hintText.textContent = 'Drag anywhere to measure an area';
      document.querySelector('.hud-hint').innerHTML = '<kbd>ESC</kbd> to cancel <span></span><kbd>DRAG</kbd> to measure <span></span><kbd>C</kbd> copy';
    } else if (requested === 'picker') {
      hintText.textContent = 'Move over any pixel, then click to copy its color';
      document.querySelector('.hud-hint').innerHTML = '<kbd>ESC</kbd> to cancel <span></span><kbd>CLICK</kbd> to copy hex';
    }
    shotEl.src = payload.screenshot;
    lensEl.style.backgroundImage = `url("${payload.screenshot}")`;
    shotEl.onload = () => {
      state.imageWidth = shotEl.naturalWidth;
      state.imageHeight = shotEl.naturalHeight;
      if (requested === 'picker') preparePixelCanvas();
    };
    if (shotEl.complete) {
      state.imageWidth = shotEl.naturalWidth || state.imageWidth;
      state.imageHeight = shotEl.naturalHeight || state.imageHeight;
      if (requested === 'picker') preparePixelCanvas();
    }
    resetSelection();
  });

  document.addEventListener('pointermove', (event) => {
    const point = pointerPosition(event);
    state.mouseX = point.x;
    state.mouseY = point.y;
    updateCrosshair(point.x, point.y);
    updateLens(point.x, point.y);
    if (state.mode === 'picker') {
      updatePickerReadout(point.x, point.y);
      captureBtn.disabled = false;
    }

    if (!state.dragging) return;
    if (state.mode === 'lasso') {
      const last = state.lassoPoints[state.lassoPoints.length - 1];
      if (!last || Math.hypot(point.x - last.x, point.y - last.y) > 2) {
        state.lassoPoints.push(point);
        updateLassoPath();
      }
    } else {
      const rect = updateRectFromPoints(state.start, point, event.shiftKey);
      drawRect(rect);
    }
  });

  document.addEventListener('pointerdown', (event) => {
    if (event.button !== 0) return;
    if (event.target.closest('.hud, .actions, .btn, .tool-hud')) return;
    if (state.mode === 'picker') {
      const point = pointerPosition(event);
      updatePickerReadout(point.x, point.y);
      finalizePicker();
      event.preventDefault();
      return;
    }
    if (state.ready) {
      resetSelection();
    }
    if (state.mode === 'lasso') beginLasso(event);
    else beginRect(event);
    event.preventDefault();
  });

  document.addEventListener('pointerup', (event) => {
    if (event.button !== 0 || !state.dragging) return;
    if (state.mode === 'lasso') finishLasso();
    else finishRect();
  });

  document.addEventListener('pointerleave', () => {
    lensEl.classList.remove('visible');
    crosshairEl.classList.add('hidden');
  });

  document.addEventListener('pointerenter', () => {
    if (!state.ready) crosshairEl.classList.remove('hidden');
  });

  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      cancel();
      return;
    }
    if (state.mode === 'picker' && (event.key === 'Enter' || event.key.toLowerCase() === 'c')) {
      event.preventDefault();
      finalizePicker();
      return;
    }
    if (state.mode === 'ruler' && (event.key === 'Enter' || event.key.toLowerCase() === 'c')) {
      event.preventDefault();
      finalizeRuler();
      return;
    }
    if (event.key === 'Enter') {
      event.preventDefault();
      if (state.ready) finalizeCapture();
      return;
    }
    if (state.ready && ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(event.key)) {
      event.preventDefault();
      const amount = event.shiftKey ? 10 : 1;
      if (event.key === 'ArrowLeft') nudgeSelection(-amount, 0);
      if (event.key === 'ArrowRight') nudgeSelection(amount, 0);
      if (event.key === 'ArrowUp') nudgeSelection(0, -amount);
      if (event.key === 'ArrowDown') nudgeSelection(0, amount);
    }
  });

  document.addEventListener('contextmenu', (event) => {
    event.preventDefault();
    cancel();
  });

  window.snapxOverlay.onNudge?.(() => {
    toast('Finish or cancel this capture first');
  });

  window.snapxOverlay.onGlobalKey?.((key) => {
    if (key === 'Escape') {
      cancel();
      return;
    }
    if (key !== 'Enter') return;
    if (state.mode === 'ruler' || state.mode === 'picker') {
      finalizeCapture();
      return;
    }
    if (!state.ready) {
      toast('Drag to select an area first');
      return;
    }
    finalizeCapture();
  });

  cancelBtn.addEventListener('click', cancel);
  captureBtn.addEventListener('click', finalizeCapture);
  rulerCopyBtn.addEventListener('click', finalizeRuler);
  rulerCloseBtn.addEventListener('click', cancel);
  pickerCopyBtn.addEventListener('click', finalizePicker);
  pickerCloseBtn.addEventListener('click', cancel);

  document.addEventListener('pointerdown', (event) => {
    if (event.button === 0 && event.target.closest('.hud, .actions, .tool-hud')) {
      event.stopPropagation();
    }
  }, true);
})();
