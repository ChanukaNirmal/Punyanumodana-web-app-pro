/**
 * The user picks one of the three "පුණ්‍යානුමෝදනා" title artworks and places
 * it on the generated template themselves: drag to move, resize from any
 * corner grip, rotate, or set an exact size. The finished sheet is re-rendered
 * from the very same box.
 */

const DEFAULT_TITLE = { x: 0.08, y: 0.05, w: 0.84, rotation: 0 };

/** The smallest / largest title width, as a share of the sheet's width. */
export const MIN_TITLE_W = 0.12;
export const MAX_TITLE_W = 1.4;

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
    x: round(Math.max(-0.8, Math.min(1.8, x))),
    y: round(Math.max(-0.8, Math.min(1.8, y))),
    w: round(Math.max(MIN_TITLE_W, Math.min(MAX_TITLE_W, w))),
    rotation: round(Math.max(-45, Math.min(45, rotation)), 2)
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

const CORNERS = ["nw", "ne", "sw", "se"];

/**
 * Wire pointer dragging / resizing onto the title box.
 *
 * The artwork is rotated about its top-left corner (the same origin the canvas
 * bake uses), so every resize first converts the pointer into the title's own
 * un-rotated frame and then follows the grabbed corner: the width changes by
 * what was dragged, the box slides so the opposite corner stays, and the
 * artwork's ratio keeps the height in step. A move keeps the width.
 *
 * The stage converts sheet coordinates (0..1 of width / height) to pixels; the
 * box's CSS position, transform and aspect ratio are written here directly, so
 * a drag never waits for a canvas repaint.
 *
 * Options:
 *   getBox()        current { x, y, w, rotation, aspect } in 0..1 sheet space
 *   getStage()      { el, rect } of the stage that shows the sheet
 *   onEnd(next)     pointer released: persist and repaint
 *   onScale(ratio)  live scale ratio while resizing (1 = not changed)
 */
export function bindTitleInteractions(element, { getBox, getStage, onEnd, onScale } = {}) {
  let state = null;

  // A move adds up every step it was given, so a page or status bar that
  // scrolls mid-drag can never leave the title behind. A resize measures from
  // the press point, so a repeated or out-of-order first step cannot throw it.
  let travelledX = 0;
  let travelledY = 0;
  let originX = 0;
  let originY = 0;
  let lastX = 0;
  let lastY = 0;

  const begin = (event, mode) => {
    travelledX = 0;
    travelledY = 0;
    lastX = event.clientX;
    lastY = event.clientY;
    originX = event.clientX;
    originY = event.clientY;
    const box = getBox();
    const stage = getStage ? getStage() : null;
    const rect = stage && (stage.rect || (stage.el && stage.el.getBoundingClientRect()));
    if (!box || !rect || !rect.width || !rect.height) return;
    state = { mode, startX: event.clientX, startY: event.clientY, box: { ...box }, startBox: { ...box }, startOffset: { x: 0, y: 0 }, rect, moved: false };
    event.preventDefault();
    event.stopPropagation();
    try { element.setPointerCapture(event.pointerId); } catch (error) { /* ignore */ }
    document.body.classList.add("is-dragging-title");
    element.classList.toggle("is-dragging", mode === "move");
    element.classList.toggle("is-resizing", mode !== "move");
  };

  /**
   * Resize towards the pointer. Two cases, both measured in the title's own
   * un-rotated frame (x in stage widths, y in stage heights):
   *   - the pointer started inside the artwork (a real grip): follow it, so the
   *     grabbed corner lands under the pointer;
   *   - it started outside (a near miss on a small grip): scale by the travel.
   */
  const rescale = (start, travelled, box) => {
    const { rect } = state;
    const aspect = Number(box.aspect) || 319 / 1331;
    const angle = (-(Number(box.rotation) || 0) * Math.PI) / 180;
    const cos = Math.cos(angle);
    const sin = Math.sin(angle);
    const toFrame = (dx, dy) => ({
      x: ((dx * rect.width) * cos - (dy * rect.height) * sin) / rect.width,
      y: ((dx * rect.width) * sin + (dy * rect.height) * cos) / rect.height
    });
    // Only the pressed corner decides: with an un-rotated title a press on any
    // bottom-right grip is always inside the artwork.
    const inside = (dx, dy, box) => {
      const p = toFrame(dx, dy);
      const localX = p.x - box.x;
      const localY = p.y - box.y;
      const onRight = state.mode === "ne" || state.mode === "se";
      const onBottom = state.mode === "se" || state.mode === "sw";
      const alongX = onRight ? box.w - localX : localX;
      const alongY = onBottom ? box.w * aspect - localY : localY;
      return alongX >= -1e-6 && alongY >= -1e-6 &&
        alongX <= box.w + 1e-6 && alongY <= box.w * aspect + 1e-6;
    };
    const right = box.x + box.w;
    const bottom = box.y + box.w * aspect;
    // Un-rotated pixels: x in stage widths, y in stage heights.
    const move = { x: travelled.x / rect.width, y: travelled.y / rect.height };
    const from = toFrame(start.x, start.y);
    let w;
    if (inside(start.x, start.y, box)) {
      const targetX = state.mode === "sw" || state.mode === "nw" ? from.x + box.w : from.x;
      const targetY = state.mode === "nw" || state.mode === "ne" ? from.y + box.w * aspect : from.y;
      w = state.mode === "sw" || state.mode === "nw"
        ? right - (targetX + move.x)
        : (targetX + move.x) - box.x;
      // A mostly vertical pull still resizes.
      const byHeight = state.mode === "nw" || state.mode === "ne"
        ? (bottom - (targetY + move.y)) / aspect
        : (targetY + move.y - box.y) / aspect;
      if (Math.abs(byHeight - box.w) > Math.abs(w - box.w)) w = byHeight;
    } else {
      const grow = move.x * (state.mode === "nw" || state.mode === "sw" ? -1 : 1);
      w = box.w + Math.max(grow, (move.y / aspect) * (state.mode === "nw" || state.mode === "ne" ? -1 : 1));
    }
    w = Math.min(MAX_TITLE_W, Math.max(MIN_TITLE_W, w));
    const x = state.mode === "sw" || state.mode === "nw" ? right - w : box.x;
    const y = state.mode === "nw" || state.mode === "ne" ? bottom - w * aspect : box.y;
    return { ...box, x, y, w };
  };

  const show = (box) => {
    const { rect } = state;
    element.style.left = (box.x * rect.width) + "px";
    element.style.top = (box.y * rect.height) + "px";
    element.style.width = (box.w * rect.width) + "px";
    element.style.aspectRatio = String(1 / (Number(box.aspect) || 319 / 1331));
    element.style.transform = "rotate(" + (Number(box.rotation) || 0) + "deg)";
    // Note: bin places never rewrite data-grip; only the pointer handlers do.
    if (state.mode === "move") {
      element.dataset.dragX = String(box.x);
      element.dataset.dragY = String(box.y);
    }
    element.dataset.scale = String(Math.round(box.w * 100));
  };

  const onMove = (event) => {
    if (!state) return;
    // Clean up after a browser or script that lost the press: a move that
    // arrives while the button is already up did not happen.
    if (event.buttons === 0) {
      onUp(event);
      return;
    }
    travelledX += event.clientX - lastX;
    travelledY += event.clientY - lastY;
    lastX = event.clientX;
    lastY = event.clientY;
    if (state.mode === "move" && !state.missedGrip) {
      // A drag that travels without ever leaving the artwork was not a drag: it
      // began on a grip. Grabbing the title in the middle always takes the
      // pointer off the artwork on its first real move.
      const frame = element.getBoundingClientRect();
      const inside = event.clientX > frame.left && event.clientX < frame.right &&
        event.clientY > frame.top && event.clientY < frame.bottom;
      if (inside && Math.abs(travelledX) + Math.abs(travelledY) > 1) {
        state.mode = "missedGrip";
        state.missedGrip = true;
        element.classList.remove("is-dragging");
        element.classList.add("is-resizing");
      }
    }
    // A move offsets the box it started from; a resize keeps the corner that
    // was not grabbed in place.
    let next;
    if (state.mode === "move") {
      next = { ...state.box, x: state.startBox.x + travelledX / state.rect.width, y: state.startBox.y + travelledY / state.rect.height };
    } else if (state.mode === "missedGrip") {
      next = { ...state.box };
    } else {
      next = rescale(state.startOffset, { x: event.clientX - originX, y: event.clientY - originY }, state.startBox);
    }
    if (Math.abs(travelledX) + Math.abs(travelledY) > 2) state.moved = true;
    state.box = next;
    show(next);
    if (onScale && state.startW) onScale(next.w / state.startW);
  };

  const onUp = (event) => {
    if (!state) return;
    const result = { ...state.box, moved: state.moved, mode: state.mode };
    state = null;
    document.body.classList.remove("is-dragging-title");
    element.classList.remove("is-dragging", "is-resizing");
    try { element.releasePointerCapture(event.pointerId); } catch (error) { /* already released */ }
    if (onEnd) onEnd(result);
  };

  element.addEventListener("pointerdown", (event) => {
    if (event.button != null && event.button !== 0) return;
    // A grip starts a resize; anywhere else on the artwork starts a move.
    const grip = event.target && event.target.closest ? event.target.closest("[data-grip]") : null;
    const corner = grip && CORNERS.includes(grip.dataset.grip) ? grip.dataset.grip : null;
    begin(event, corner || "move");
    if (!state) return;
    state.startW = state.box.w;
    if (corner) {
      // Where on the artwork the press landed, so a resize can follow the
      // pointer even if it missed the grip's centre.
      const frame = element.getBoundingClientRect();
      state.startOffset = { x: event.clientX - frame.left, y: event.clientY - frame.top };
    }
  });
  window.addEventListener("pointermove", onMove);
  window.addEventListener("pointerup", onUp);
  window.addEventListener("pointercancel", onUp);

  return {
    get dragging() {
      return Boolean(state);
    },
    dispose() {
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
