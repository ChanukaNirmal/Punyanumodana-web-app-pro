/**
 * The user picks one of the three "පුණ්‍යානුමෝදනා" title artworks and places
 * it on the generated template themselves: drag to move, resize, rotate from
 * the corner grip. The finished sheet is re-rendered from the very same box.
 */

const DEFAULT_TITLE = { x: 0.08, y: 0.05, w: 0.84, rotation: 0 };

export function defaultTitleBox() {
  return { ...DEFAULT_TITLE };
}

function round(value, digits = 4) {
  const factor = Math.pow(10, digits);
  return Math.round(value * factor) / factor;
}

/** Persisted form: numbers rounded so the same sheet always re-renders identically. */
export function normalizeTitleBox(box) {
  if (!box) return null;
  const x = Number(box.x);
  const y = Number(box.y);
  const w = Number(box.w);
  const rotation = Number(box.rotation) || 0;
  if (![x, y, w].every(Number.isFinite) || w <= 0) return null;
  return {
    x: round(Math.max(-0.5, Math.min(1.5, x))),
    y: round(Math.max(-0.5, Math.min(1.5, y))),
    w: round(Math.max(0.08, Math.min(1.6, w))),
    rotation: round(Math.max(-25, Math.min(25, rotation)), 2)
  };
}

/** Box on the preview stage's canvas space (centres kept when resizing). */
export function boxToCanvas(box, canvasWidth, canvasHeight) {
  const aspect = titleAspect(box);
  const width = box.w * canvasWidth;
  const height = width * aspect;
  return {
    x: box.x * canvasWidth,
    y: box.y * canvasHeight,
    width,
    height,
    rotation: box.rotation
  };
}

function titleAspect(box) {
  // The title assets are 1331 x 319; the box is the artwork's own ratio so the
  // sticker, the preview and the final render agree.
  return Number(box.aspect) || 319 / 1331;
}

export function setTitleAspect(box, image) {
  if (!image) return box;
  const w = image.naturalWidth || image.width;
  const h = image.naturalHeight || image.height;
  if (w && h) box.aspect = h / w;
  return box;
}

export function canvasToBox(rect, canvasWidth, canvasHeight) {
  return normalizeTitleBox({
    x: rect.x / canvasWidth,
    y: rect.y / canvasHeight,
    w: rect.width / canvasWidth,
    rotation: rect.rotation || 0
  });
}

/**
 * Wire pointer dragging / resizing onto an element. Handlers receive a copy of
 * the current box; `commit(next)` is called on every change (cheap: the stage
 * only repositions the image) and `done()` on release.
 */
export function bindTitleInteractions(element, handle, { getBox, commit, stageAspect }) {
  const state = { mode: null, start: null, box: null };

  const onDown = (event) => {
    if (event.button != null && event.button !== 0) return;
    const target = event.target && event.target.dataset ? event.target.dataset.grip : "";
    state.mode = target === "resize" ? "resize" : "move";
    state.box = getBox();
    state.start = { clientX: event.clientX, clientY: event.clientY, box: { ...state.box } };
    state.rect = handle.element.getBoundingClientRect();
    event.preventDefault();
    event.stopPropagation();
    try { handle.element.setPointerCapture(event.pointerId); } catch (error) { /* ignore */ }
    document.body.classList.add("is-dragging-title");
  };

  const onMove = (event) => {
    if (!state.mode || !state.start) return;
    const rect = state.rect;
    if (!rect || !rect.width || !rect.height) return;
    const dx = (event.clientX - state.start.clientX) / rect.width;
    const dy = (event.clientY - state.start.clientY) / rect.height;
    const base = state.start.box;
    if (state.mode === "move") {
      commit({ ...base, x: base.x + dx, y: base.y + dy });
      return;
    }
    // Resize from the lower-right grip: the width follows the pointer distance
    // along the title's own axis, so a rotated sticker still keeps its amount.
    const angle = ((base.rotation || 0) * Math.PI) / 180;
    const alongX = dx * Math.cos(angle) + dy * Math.sin(angle);
    const alongY = -dx * Math.sin(angle) + dy * Math.cos(angle);
    const grow = alongX + alongY * stageAspect;
    commit({ ...base, w: base.w * (1 + grow * 2) });
  };

  const onUp = (event) => {
    if (!state.mode) return;
    state.mode = null;
    state.box = null;
    state.start = null;
    document.body.classList.remove("is-dragging-title");
    try { handle.element.releasePointerCapture(event.pointerId); } catch (error) { /* already released */ }
  };

  element.addEventListener("pointerdown", onDown);
  window.addEventListener("pointermove", onMove);
  window.addEventListener("pointerup", onUp);
  window.addEventListener("pointercancel", onUp);

  const rotate = (delta) => {
    const box = getBox();
    commit({ ...box, rotation: (Number(box.rotation) || 0) + delta });
  };

  return {
    rotate,
    dispose() {
      element.removeEventListener("pointerdown", onDown);
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);
    }
  };
}

/**
 * When the artwork has no reserved heading space, the sheet grows by a band on
 * top (ivory, bordered) so the title always fits without covering the art.
 */
export function composeSheet(base, bandHeightRatio) {
  const band = Math.max(0, Math.round(base.height * (Number(bandHeightRatio) || 0)));
  if (!band) return { canvas: base, band: 0 };
  const canvas = document.createElement("canvas");
  canvas.width = base.width;
  canvas.height = base.height + band;
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = "#FFFBF1";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(base, 0, band);
  // A thin gold rule between the band and the artwork.
  const rule = ctx.createLinearGradient(0, 0, canvas.width, 0);
  rule.addColorStop(0, "rgba(213, 160, 33, 0)");
  rule.addColorStop(0.2, "rgba(181, 134, 26, 0.9)");
  rule.addColorStop(0.8, "rgba(181, 134, 26, 0.9)");
  rule.addColorStop(1, "rgba(213, 160, 33, 0)");
  ctx.fillStyle = rule;
  ctx.fillRect(0, band, canvas.width, Math.max(1, Math.round(canvas.width * 0.0015)));
  return { canvas, band };
}
