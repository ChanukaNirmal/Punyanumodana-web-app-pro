/**
 * The built-in "Golden Merit" sheet: the always-available, free, instant way to
 * get a finished poster that looks exactly like the reference design
 * (maroon title banner, sunlit Buddha and bodhi tree, large ivory panel with a
 * gold frame, lotuses and a red-gold ribbon).
 *
 * The artwork itself lives in assets/golden-merit-base.jpg with the photo
 * collage area left as an empty golden glow. This module only places the
 * user's one or two photographs into that area with soft, light-fed edges, so
 * the result never depends on an AI service being available.
 *
 * The same module also owns the numbers that describe this layout, so the AI
 * route (which is asked to imitate the same design) can reuse the title
 * position and the style reference image.
 */

export const GOLDEN_BASE_URL = "assets/golden-merit-base.jpg";
export const GOLDEN_STYLE_REF_URL = "assets/golden-style-ref.jpg";

/** Photo collage area, as shares of the sheet (x, y, width, height). */
export const PHOTO_ZONE = Object.freeze({ x: 0, y: 0.158, w: 0.585, h: 0.324 });

/**
 * Where the "පුණ්‍යානුමෝදනා" title sits inside the maroon banner (shares of
 * the sheet; the title artwork is 1331 x 319, so its height follows its width).
 */
export const GOLDEN_TITLE_BOX = Object.freeze({ x: 0.265, y: 0.0625, w: 0.47, rotation: 0 });

/**
 * The ivory panel's writing area (shares of the sheet). Its colour fades from
 * cream to light gold, so the generic "find the pale rectangle" search can
 * settle on a small patch of it; for this design the known area is used.
 */
export const GOLDEN_REGION = Object.freeze({ left: 0.11, top: 0.525, right: 0.89, bottom: 0.865 });

/**
 * Prefer the known golden panel when the detected area sits inside it but
 * covers clearly less of it. A sheet laid out differently keeps its own
 * detected area.
 */
export function refineGoldenRegion(found) {
  const g = GOLDEN_REGION;
  const cx = (found.left + found.right) / 2;
  const cy = (found.top + found.bottom) / 2;
  const inside = cx > g.left && cx < g.right && cy > g.top && cy < g.bottom;
  const area = (r) => Math.max(0, r.right - r.left) * Math.max(0, r.bottom - r.top);
  if (inside && area(found) < area(g) * 0.8) return { ...g };
  return found;
}

let basePromise = null;

function loadImage(url) {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.decoding = "async";
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error("Golden template එක load කළ නොහැක."));
    image.src = url;
  });
}

export function loadGoldenBase() {
  if (!basePromise) {
    basePromise = loadImage(GOLDEN_BASE_URL).catch((error) => {
      basePromise = null;
      throw error;
    });
  }
  return basePromise;
}

function makeCanvas(width, height) {
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(width));
  canvas.height = Math.max(1, Math.round(height));
  return canvas;
}

/** Draw `image` into the rectangle like CSS object-fit: cover, biased to the upper part (faces). */
function drawCover(ctx, image, width, height, focusY = 0.32) {
  const iw = image.naturalWidth || image.width;
  const ih = image.naturalHeight || image.height;
  const scale = Math.max(width / iw, height / ih);
  const dw = iw * scale;
  const dh = ih * scale;
  const dx = (width - dw) / 2;
  const dy = (height - dh) * focusY;
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(image, dx, dy, dw, dh);
}

/** Multiply the canvas alpha with a linear ramp along one edge (0 at the edge, 1 after `size`). */
function feather(ctx, width, height, edge, size) {
  if (size <= 0) return;
  let gradient;
  if (edge === "left") gradient = ctx.createLinearGradient(0, 0, size, 0);
  else if (edge === "right") gradient = ctx.createLinearGradient(width, 0, width - size, 0);
  else if (edge === "top") gradient = ctx.createLinearGradient(0, 0, 0, size);
  else gradient = ctx.createLinearGradient(0, height, 0, height - size);
  // An eased ramp reads as light, not as a vignette.
  gradient.addColorStop(0, "rgba(0,0,0,0)");
  gradient.addColorStop(0.35, "rgba(0,0,0,0.35)");
  gradient.addColorStop(0.7, "rgba(0,0,0,0.85)");
  gradient.addColorStop(1, "rgba(0,0,0,1)");
  ctx.globalCompositeOperation = "destination-in";
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, width, height);
  ctx.globalCompositeOperation = "source-over";
}

function softTile(image, width, height, edges) {
  const tile = makeCanvas(width, height);
  const ctx = tile.getContext("2d");
  drawCover(ctx, image, tile.width, tile.height);
  // Warm the photograph a touch so it sits in the golden light.
  ctx.globalCompositeOperation = "soft-light";
  ctx.fillStyle = "rgba(255, 196, 96, 0.22)";
  ctx.fillRect(0, 0, tile.width, tile.height);
  ctx.globalCompositeOperation = "source-over";
  for (const [edge, ratio] of Object.entries(edges)) {
    feather(ctx, tile.width, tile.height, edge, ratio * Math.min(tile.width, tile.height));
  }
  return tile;
}

/**
 * Build the finished sheet: base artwork + the user's photographs.
 * @param {Array<HTMLImageElement|ImageBitmap>} photos one or two decoded photos
 * @returns {Promise<HTMLCanvasElement>}
 */
export async function composeGoldenSheet(photos) {
  const list = (photos || []).filter(Boolean).slice(0, 2);
  if (!list.length) throw new Error("අවම වශයෙන් එක් ඡායාරූපයක් අවශ්‍යයි.");
  const base = await loadGoldenBase();
  const canvas = makeCanvas(base.naturalWidth, base.naturalHeight);
  const ctx = canvas.getContext("2d");
  ctx.drawImage(base, 0, 0, canvas.width, canvas.height);

  const zx = PHOTO_ZONE.x * canvas.width;
  const zy = PHOTO_ZONE.y * canvas.height;
  const zw = PHOTO_ZONE.w * canvas.width;
  const zh = PHOTO_ZONE.h * canvas.height;

  if (list.length === 1) {
    const tile = softTile(list[0], zw, zh, { right: 0.3, top: 0.05, bottom: 0.08 });
    ctx.drawImage(tile, zx, zy);
  } else {
    // Two photographs overlap slightly and melt into each other.
    const overlap = zw * 0.12;
    const tileW = zw / 2 + overlap / 2;
    const first = softTile(list[0], tileW, zh, { right: 0.22, top: 0.05, bottom: 0.08 });
    const second = softTile(list[1], tileW, zh, { left: 0.22, right: 0.26, top: 0.05, bottom: 0.08 });
    ctx.drawImage(first, zx, zy);
    ctx.drawImage(second, zx + zw - tileW, zy);
  }
  return canvas;
}
