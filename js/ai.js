/**
 * The sheet ChatGPT designed, made ready for the preview and the final render.
 *
 * - `composeTemplate` fits the artwork to the printable sheet and, when the
 *   detected placeholder sits too close to the top edge for a title to sit
 *   above it, adds a slim ivory band on top (with the region shifted down).
 * - `bakeTitle` draws the user's chosen "පුණ්‍යානුමෝදනා" artwork on the sheet at
 *   exactly the box they dragged on screen (0..1 of the sheet, rotation in
 *   degrees), so what is previewed is what is saved.
 */

import { boxToCanvas, composeSheet, normalizeTitleBox, setTitleAspect } from "./overlay.js";

/** Title artwork should not sit under ~5 % of the sheet's height. */
const MIN_TITLE_BAND = 0.05;
const TITLE_W = 84;

export function composeTemplate(base, region) {
  const band = Math.max(0, MIN_TITLE_BAND - region.top);
  if (band <= 0) return { canvas: base, region, band: 0 };
  const composed = composeSheet(base, band);
  return {
    canvas: composed.canvas,
    region: {
      ...region,
      top: region.top + band,
      bottom: region.bottom + band
    },
    band
  };
}

/** @returns {{box:object, band:number}} the box with an `aspect` for the artwork. */
export function prepareTitleBox(image, saved) {
  // A title left at (or beyond) full width after resizing would spill over the
  // sheet edge on load; it is brought back just inside the margins.
  const base = normalizeTitleBox(saved) || normalizeTitleBox({ x: 0.08, y: 0.03, w: 0.84, rotation: 0 });
  const fitted = base.w > 0.92 ? { ...base, w: 0.92, x: Math.max(0, Math.min(1 - 0.92, base.x)) } : base;
  return setTitleAspect({ ...fitted }, image);
}

/**
 * Draw the artwork into `ctx` at the box. With `outline` the placement (used by
 * the editable stage) also gets a faint bounding frame so it stays visible on
 * both light and dark art.
 */
export function bakeTitle(ctx, image, box, width, height, { outline = false } = {}) {
  const rect = boxToCanvas(box, width, height);
  ctx.save();
  ctx.translate(rect.x + rect.width / 2, rect.y + rect.height / 2);
  if (rect.rotation) ctx.rotate((rect.rotation * Math.PI) / 180);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  ctx.shadowColor = "rgba(0, 0, 0, 0.32)";
  ctx.shadowBlur = Math.max(2, rect.width * 0.012);
  ctx.shadowOffsetY = Math.max(1, rect.width * 0.004);
  ctx.drawImage(image, -rect.width / 2, -rect.height / 2, rect.width, rect.height);
  ctx.restore();
  if (outline) {
    ctx.save();
    ctx.translate(rect.x + rect.width / 2, rect.y + rect.height / 2);
    if (rect.rotation) ctx.rotate((rect.rotation * Math.PI) / 180);
    ctx.strokeStyle = "rgba(213, 160, 33, 0.9)";
    ctx.lineWidth = Math.max(1, rect.width * 0.004);
    ctx.setLineDash([Math.max(4, rect.width * 0.02), Math.max(3, rect.width * 0.014)]);
    ctx.strokeRect(-rect.width / 2, -rect.height / 2, rect.width, rect.height);
    ctx.restore();
  }
  return rect;
}

export const TITLE_WIDTH = TITLE_W;
