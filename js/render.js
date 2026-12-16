/** Canvas poster renderer: Sinhala text fitted inside the template placeholder. */

import { normalizeRegion } from "./storage.js";
import { bakeTitle } from "./ai.js";
import { paintAiTopic } from "./poster.js";

export const DEFAULT_REGION = Object.freeze({
  left: 0.055,
  top: 0.548,
  right: 0.945,
  bottom: 0.87
});

const FONT_STACK = '"Noto Serif Sinhala", "Iskoola Pota", "Noto Sans Sinhala", serif';
const MIN_TEXT_SIZE = 28;
/** Last resort on a small panel: still legible when printed at A4. */
const MIN_READABLE_SIZE = 14;
const TEXT_DARK = "#4A2110";
const TEXT_LIGHT = "#FFF8E8";

/** Posters (built-in and custom) are rendered at this width. */
export const FINAL_WIDTH = 1600;

export class TextFitError extends Error {
  constructor(message) {
    super(message);
    this.name = "TextFitError";
  }
}

let fontPromise = null;

export function ensureFont() {
  if (!fontPromise) {
    fontPromise = (async () => {
      if (document.fonts && document.fonts.load) {
        try {
          await document.fonts.load('400 64px "Noto Serif Sinhala"', "පුණ්‍යානුමෝදනා");
          await document.fonts.ready;
        } catch (error) {
          // The fallback Sinhala face still renders; do not block the app.
        }
      }
    })();
  }
  return fontPromise;
}

export function loadImage(source) {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.decoding = "async";
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error("රූපය කියවිය නොහැක"));
    image.src = source;
  });
}

export async function imageFromFile(file) {
  // Prefer Blob URLs. Some iOS Home Screen/WebKit builds have failed to expose
  // FileReader correctly, so do not depend on that global for the normal path.
  if (file && typeof file.arrayBuffer === "function") {
    let url = "";
    try {
      const buffer = await file.arrayBuffer();
      url = URL.createObjectURL(new Blob([buffer], { type: file.type || "application/octet-stream" }));
      return await loadImage(url);
    } finally {
      if (url) URL.revokeObjectURL(url);
    }
  }

  if (typeof FileReader === "undefined") {
    throw new Error("මෙම බ්‍රවුසරයේ රූප ගොනු කියවීමට සහාය නැත");
  }

  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("ගොනුව කියවිය නොහැක"));
    reader.onload = () => {
      const image = new Image();
      image.onload = () => resolve(image);
      image.onerror = () => reject(new Error("මෙම රූප ආකෘතිය සහාය නොදක්වයි"));
      image.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  });
}

export function rasterizeTemplate(image, builtIn = false) {
  const sourceWidth = image.naturalWidth || image.width;
  const sourceHeight = image.naturalHeight || image.height;
  if (!sourceWidth || !sourceHeight) throw new Error("රූපයේ මානයන් නොමැත");
  let scale = 1;
  if (builtIn) {
    scale = 2;
  } else {
    const longest = Math.max(sourceWidth, sourceHeight);
    if (longest > 3200) scale = 3200 / longest;
    else if (longest < 1800) scale = 1800 / longest;
  }
  const width = Math.max(1, Math.round(sourceWidth * scale));
  const height = Math.max(1, Math.round(sourceHeight * scale));
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  ctx.fillStyle = "#FFF9EE";
  ctx.fillRect(0, 0, width, height);
  ctx.drawImage(image, 0, 0, width, height);
  return canvas;
}

export function previewCanvas(templateCanvas, maxWidth = 860) {
  const scale = Math.min(1, maxWidth / templateCanvas.width);
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(templateCanvas.width * scale));
  canvas.height = Math.max(1, Math.round(templateCanvas.height * scale));
  const ctx = canvas.getContext("2d");
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(templateCanvas, 0, 0, canvas.width, canvas.height);
  return canvas;
}

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

/** Port of the Android TemplateRegionDetector: largest pale connected area. */
export function detectRegion(templateCanvas) {
  if (!templateCanvas || templateCanvas.width < 20 || templateCanvas.height < 20) {
    return { ...DEFAULT_REGION };
  }
  const width = 360;
  const height = Math.max(1, Math.round(templateCanvas.height * (width / templateCanvas.width)));
  const small = document.createElement("canvas");
  small.width = width;
  small.height = height;
  const smallCtx = small.getContext("2d", { willReadFrequently: true });
  smallCtx.imageSmoothingEnabled = true;
  smallCtx.imageSmoothingQuality = "high";
  smallCtx.drawImage(templateCanvas, 0, 0, width, height);
  const data = smallCtx.getImageData(0, 0, width, height).data;
  const total = width * height;
  const pale = new Uint8Array(total);
  for (let i = 0; i < total; i += 1) {
    const offset = i * 4;
    const r = data[offset];
    const g = data[offset + 1];
    const b = data[offset + 2];
    const max = Math.max(r, Math.max(g, b));
    const min = Math.min(r, Math.min(g, b));
    pale[i] = r >= 198 && g >= 194 && b >= 180 && max - min <= 58 ? 1 : 0;
  }
  const visited = new Uint8Array(total);
  const queue = new Int32Array(total);
  const minArea = Math.round(total * 0.018);
  let bestArea = 0;
  let best = null;
  for (let start = 0; start < total; start += 1) {
    if (!pale[start] || visited[start]) continue;
    let head = 0;
    let tail = 0;
    queue[tail++] = start;
    visited[start] = 1;
    let count = 0;
    let minX = width;
    let maxX = 0;
    let minY = height;
    let maxY = 0;
    while (head < tail) {
      const index = queue[head++];
      const x = index % width;
      const y = (index / width) | 0;
      count += 1;
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
      if (x > 0 && pale[index - 1] && !visited[index - 1]) {
        visited[index - 1] = 1;
        queue[tail++] = index - 1;
      }
      if (x + 1 < width && pale[index + 1] && !visited[index + 1]) {
        visited[index + 1] = 1;
        queue[tail++] = index + 1;
      }
      if (y > 0 && pale[index - width] && !visited[index - width]) {
        visited[index - width] = 1;
        queue[tail++] = index - width;
      }
      if (y + 1 < height && pale[index + width] && !visited[index + width]) {
        visited[index + width] = 1;
        queue[tail++] = index + width;
      }
    }
    const boxWidth = maxX - minX + 1;
    const boxHeight = maxY - minY + 1;
    const usable = count >= minArea && boxWidth >= width * 0.3 && boxHeight >= height * 0.12;
    if (usable && count > bestArea) {
      bestArea = count;
      best = {
        left: minX / width,
        top: minY / height,
        right: (maxX + 1) / width,
        bottom: (maxY + 1) / height
      };
    }
  }
  const box = best || {
    left: DEFAULT_REGION.left,
    top: DEFAULT_REGION.top,
    right: DEFAULT_REGION.right,
    bottom: DEFAULT_REGION.bottom
  };
  const insetX = Math.max(0.012, (box.right - box.left) * 0.035);
  const insetY = Math.max(0.018, (box.bottom - box.top) * 0.045);
  const result = normalizeRegion({
    left: clamp(box.left + insetX, 0, 0.95),
    top: clamp(box.top + insetY, 0, 0.95),
    right: clamp(box.right - insetX, 0.05, 1),
    bottom: clamp(box.bottom - insetY, 0.05, 1)
  });
  if (result.right - result.left < 0.25 || result.bottom - result.top < 0.08) {
    return { ...DEFAULT_REGION };
  }
  return result;
}

function fontString(size) {
  return "400 " + size + "px " + FONT_STACK;
}

function lineMetrics(ctx, size) {
  const sample = ctx.measureText("පුණ්‍යානුමෝදනා Ag");
  const ascent = Number.isFinite(sample.fontBoundingBoxAscent) && sample.fontBoundingBoxAscent > 0
    ? sample.fontBoundingBoxAscent
    : size * 0.92;
  const descent = Number.isFinite(sample.fontBoundingBoxDescent) && sample.fontBoundingBoxDescent > 0
    ? sample.fontBoundingBoxDescent
    : size * 0.32;
  return {
    ascent,
    descent,
    lineHeight: (ascent + descent) * 1.14
  };
}

function graphemes(value) {
  if (typeof Intl !== "undefined" && Intl.Segmenter) {
    try {
      const segmenter = new Intl.Segmenter("si", { granularity: "grapheme" });
      return Array.from(segmenter.segment(value), (item) => item.segment);
    } catch (error) {
      // Fall through to code points.
    }
  }
  return Array.from(value);
}

function splitLongWord(ctx, word, maxWidth) {
  const pieces = graphemes(word);
  const chunks = [];
  let current = "";
  for (const piece of pieces) {
    const candidate = current + piece;
    if (current && ctx.measureText(candidate).width > maxWidth) {
      chunks.push(current);
      current = piece;
    } else {
      current = candidate;
    }
  }
  if (current) chunks.push(current);
  return chunks;
}

function wrapText(ctx, text, maxWidth) {
  const lines = [];
  const paragraphs = String(text).replace(/\r\n?/g, "\n").split("\n");
  for (const paragraph of paragraphs) {
    const clean = paragraph.trim();
    if (!clean) {
      lines.push("");
      continue;
    }
    const words = clean.split(/\s+/);
    let line = "";
    for (const word of words) {
      const candidate = line ? line + " " + word : word;
      if (ctx.measureText(candidate).width <= maxWidth) {
        line = candidate;
        continue;
      }
      if (line) {
        lines.push(line);
        line = "";
      }
      if (ctx.measureText(word).width <= maxWidth) {
        line = word;
        continue;
      }
      const chunks = splitLongWord(ctx, word, maxWidth);
      if (chunks.length > 1) {
        lines.push(...chunks.slice(0, -1));
        line = chunks[chunks.length - 1] || "";
      } else {
        line = chunks[0] || word;
      }
    }
    lines.push(line);
  }
  return lines;
}

function measureLayout(ctx, text, size, maxWidth) {
  ctx.font = fontString(size);
  const metrics = lineMetrics(ctx, size);
  const lines = wrapText(ctx, text, maxWidth);
  return {
    size,
    lines,
    ...metrics,
    height: lines.length * metrics.lineHeight
  };
}

export function fitText(ctx, text, box, minSize = MIN_TEXT_SIZE) {
  const maxWidth = Math.max(1, box.width - 4);
  const maxHeight = Math.max(1, box.height - 8);
  let maxSize = Math.min(140, Math.round(maxWidth * 0.088), Math.round(maxHeight * 0.23));
  maxSize = Math.max(maxSize, minSize);
  let low = minSize;
  let high = maxSize;
  let best = null;
  while (low <= high) {
    const mid = Math.floor((low + high) / 2);
    const layout = measureLayout(ctx, text, mid, maxWidth);
    if (layout.height <= maxHeight) {
      best = layout;
      low = mid + 1;
    } else {
      high = mid - 1;
    }
  }
  if (!best) {
    // A narrow banner can still carry the blessing if it is set a little
    // smaller: the floor is lowered in steps before the panel is declared full.
    for (let size = minSize - 2; size >= MIN_READABLE_SIZE; size -= 2) {
      const layout = measureLayout(ctx, text, size, maxWidth);
      if (layout.height <= maxHeight) return layout;
    }
    throw new TextFitError("පෙළ දිග වැඩියි. අමතර පණිවිඩය කෙටි කරන්න හෝ පෙළ ස්ථානය විශාල කරන්න.");
  }
  return best;
}

// Photo/placeholder layouts, tried from the largest photo to the smallest so
// the donor photo and the whole blessing always fit inside the placeholder.
const PHOTO_SIDE_RATIOS = [0.44, 0.4, 0.36, 0.32, 0.28, 0.24, 0.2, 0.16];
const PHOTO_TOP_RATIOS = [0.42, 0.38, 0.34, 0.3, 0.26, 0.22, 0.18];

function tryFit(ctx, text, box, minSize) {
  try {
    return fitText(ctx, text, box, minSize);
  } catch (error) {
    if (error instanceof TextFitError) return null;
    throw error;
  }
}

function choosePhotoLayout(ctx, text, box) {
  const gap = Math.max(10, box.width * 0.03);
  const collect = (minSize) => {
    const side = [];
    for (const ratio of PHOTO_SIDE_RATIOS) {
      const textBox = {
        x: box.x,
        y: box.y,
        width: box.width * (1 - ratio) - gap,
        height: box.height
      };
      if (textBox.width < 80) continue;
      const layout = tryFit(ctx, text, textBox, minSize);
      if (layout) side.push({ kind: "side", ratio, textBox, layout, minSize });
    }
    if (side.length) return side[0];

    const top = [];
    for (const ratio of PHOTO_TOP_RATIOS) {
      const textBox = {
        x: box.x,
        y: box.y + box.height * ratio + gap,
        width: box.width,
        height: box.height * (1 - ratio) - gap
      };
      if (textBox.height < 60) continue;
      const layout = tryFit(ctx, text, textBox, minSize);
      if (layout) top.push({ kind: "top", ratio, textBox, layout, minSize });
    }
    return top[0] || null;
  };
  return collect(MIN_TEXT_SIZE) || collect(20);
}

function averageLuminance(ctx, box) {
  const left = Math.max(0, Math.floor(box.x));
  const top = Math.max(0, Math.floor(box.y));
  const right = Math.min(ctx.canvas.width, Math.ceil(box.x + box.width));
  const bottom = Math.min(ctx.canvas.height, Math.ceil(box.y + box.height));
  if (right <= left || bottom <= top) return 255;
  const image = ctx.getImageData(left, top, right - left, bottom - top).data;
  const stepX = Math.max(1, Math.floor((right - left) / 40));
  const stepY = Math.max(1, Math.floor((bottom - top) / 40));
  const width = right - left;
  let total = 0;
  let count = 0;
  for (let y = 0; y < bottom - top; y += stepY) {
    for (let x = 0; x < width; x += stepX) {
      const offset = (y * width + x) * 4;
      total += (image[offset] * 299 + image[offset + 1] * 587 + image[offset + 2] * 114) / 1000;
      count += 1;
    }
  }
  return count ? total / count : 255;
}

function smoothstep(t) {
  const c = Math.max(0, Math.min(1, t));
  return c * c * (3 - 2 * c);
}

// Fills the area with the donor photo, right-aligned, and feathers all edges so
// the border blends into the poster. The crop is centred horizontally and biased
// upwards so the subject sits in the middle with the head kept in frame.
function drawDonorPhoto(ctx, photo, area) {
  const w = Math.max(1, Math.round(area.width));
  const h = Math.max(1, Math.round(area.height));
  const pw = photo.naturalWidth || photo.width;
  const ph = photo.naturalHeight || photo.height;
  const scale = Math.max(w / pw, h / ph);
  const sw = w / scale;
  const sh = h / scale;
  const sx = (pw - sw) / 2;
  const sy = (ph - sh) * 0.35;

  const work = document.createElement("canvas");
  work.width = w;
  work.height = h;
  const wctx = work.getContext("2d", { willReadFrequently: true });
  wctx.imageSmoothingEnabled = true;
  wctx.imageSmoothingQuality = "high";
  wctx.drawImage(photo, sx, sy, sw, sh, 0, 0, w, h);

  const feather = Math.max(8, Math.min(w, h) * 0.16);
  const image = wctx.getImageData(0, 0, w, h);
  const data = image.data;
  for (let y = 0; y < h; y++) {
    const dy = Math.min(y + 0.5, h - y - 0.5);
    for (let x = 0; x < w; x++) {
      const dx = Math.min(x + 0.5, w - x - 0.5);
      const alpha = smoothstep(Math.min(dx, dy) / feather);
      const i = (y * w + x) * 4 + 3;
      data[i] = Math.round(data[i] * alpha);
    }
  }
  wctx.putImageData(image, 0, 0);

  ctx.drawImage(work, area.x, area.y);
}

function drawAlignedText(ctx, box, layout, color, textAlign) {
  ctx.save();
  ctx.beginPath();
  ctx.rect(box.x, box.y, box.width, box.height);
  ctx.clip();
  ctx.fillStyle = color;
  ctx.textAlign = textAlign;
  ctx.textBaseline = "alphabetic";
  const totalHeight = layout.height;
  const startY = box.y + (box.height - totalHeight) / 2;
  const leading = (layout.lineHeight - layout.ascent - layout.descent) / 2;
  let baseline = startY + leading + layout.ascent;
  const anchorX = textAlign === "left" ? box.x : box.x + box.width / 2;
  ctx.font = fontString(layout.size);
  for (const line of layout.lines) {
    if (line) ctx.fillText(line, anchorX, baseline);
    baseline += layout.lineHeight;
  }
  ctx.restore();
}

/**
 * Top-anchored rendering used by the built-in poster: the max text size is
 * limited so the full blessing sits in the upper part of the placeholder and
 * a donor portrait keeps its space underneath.
 */
/**
 * Finds the donor medallion in the bottom-right of the placeholder by looking
 * for the red block that `composeResult` stamps over it. Returns true only when
 * the stamp is clearly present, so an empty placeholder still uses its full
 * width.
 */
function findDonorStamp(ctx, box, canvasHeight) {
  const w = Math.max(1, Math.floor(box.width));
  const scanTop = Math.floor(box.y + box.height * 0.5);
  const scanBottom = Math.min(canvasHeight, Math.floor(box.y + box.height));
  const scanHeight = scanBottom - scanTop;
  if (scanHeight < 4 || w < 4) return false;
  const data = ctx.getImageData(Math.floor(box.x), scanTop, w, scanHeight).data;
  const right = Math.floor(w * 0.55);
  let hits = 0;
  for (let y = 0; y < scanHeight; y += 2) {
    for (let x = right; x < w; x += 2) {
      const i = (y * w + x) * 4;
      const r = data[i];
      const g = data[i + 1];
      const b = data[i + 2];
      if (r > 90 && r < 175 && g < 85 && b < 85) hits += 1;
    }
  }
  return hits > 30;
}

function renderHeadered(templateCanvas, normalizedRegion, text, { maxHeightRatio = 0.62, reservePhoto = false, topicTopRatio = 0 } = {}) {
  const region = normalizeRegion(normalizedRegion);
  const output = document.createElement("canvas");
  output.width = templateCanvas.width;
  output.height = templateCanvas.height;
  const ctx = output.getContext("2d", { willReadFrequently: true });
  ctx.drawImage(templateCanvas, 0, 0);
  const padX = Math.round(output.width * 0.026);
  const padTop = Math.round(output.height * 0.03);
  const regionTop = region.top * output.height;
  const regionHeight = (region.bottom - region.top) * output.height;
  const box = {
    x: region.left * output.width + padX,
    y: regionTop + padTop,
    width: (region.right - region.left) * output.width - padX * 2,
    height: regionHeight - padTop * 2
  };
  if (box.width < 80 || box.height < 80) throw new TextFitError("පෙළ ස්ථානය කුඩා වැඩියි");
  const color = averageLuminance(ctx, box) > 145 ? TEXT_DARK : TEXT_LIGHT;
  // With the donor portrait in place (medallion detected) the blessing keeps to
  // the upper part so the portrait stays visible; on an empty placeholder the
  // paragraph may use most of the box.
  const stamped = reservePhoto || findDonorStamp(ctx, box, output.height);
  // The topic heading (painted by the template) occupies the top of the
  // placeholder, so the blessing starts below it and grows downwards.
  const heading = Math.round(regionHeight * Math.max(0, Math.min(0.9, topicTopRatio)));
  const textBox = {
    x: box.x,
    y: box.y + heading,
    width: box.width,
    height: (box.height - heading) * (stamped ? maxHeightRatio : 0.84)
  };
  const layout = fitText(ctx, text, textBox);
  drawAnchoredText(ctx, textBox, layout, color, "center");
  return { canvas: output, layout, box: textBox, color };
}

/**
 * The template ChatGPT designed.
 *
 * Its placeholder was found by detect.js (a 0..1 region). The topic heading is
 * painted at the top of that panel by poster.js; `topicTopRatio` is how much of
 * the panel it takes. The blessing is fitted inside the rest of the panel and
 * starts right under the heading. When `align === "middle"` (the panel has no
 * heading of its own) the paragraph is centred vertically, so the sheet stays
 * balanced.
 */
function renderAiSheet(templateCanvas, normalizedRegion, text, { topicTopRatio = 0, align = "middle", minSize = MIN_TEXT_SIZE, titleBox = null, titleImage = null, topic = "", alternate = null } = {}) {
  const paint = (region) => {
    const draft = document.createElement("canvas");
    draft.width = templateCanvas.width;
    draft.height = templateCanvas.height;
    const ctx = draft.getContext("2d", { willReadFrequently: true });
    ctx.drawImage(templateCanvas, 0, 0);
    return composeAiSheet(ctx, draft, region, text, { topicTopRatio, align, minSize, titleBox, titleImage, topic });
  };
  try {
    return paint(normalizedRegion);
  } catch (error) {
    // A narrow banner cannot hold a paragraph; the detector's second choice,
    // the roomiest clean panel of the sheet, is tried before giving up.
    if (!(error instanceof TextFitError) || !alternate) throw error;
    return paint(alternate);
  }
}

function composeAiSheet(ctx, output, normalizedRegion, text, { topicTopRatio, align, minSize, titleBox, titleImage, topic }) {
  const region = normalizeRegion(normalizedRegion);
  ctx.clearRect(0, 0, output.width, output.height);

  // Topics are written above the empty panel, in the room the designer left.
  const heading = !align || align === "middle" ? 0 : Math.max(0, Math.min(0.75, topicTopRatio));
  if (topic) paintAiTopic(ctx, region, topic, { width: output.width, height: output.height, align: heading ? "top" : "middle" });

  const padX = Math.round(output.width * 0.012);
  const padY = Math.round(output.height * 0.01);
  const panelHeight = (region.bottom - region.top) * output.height;
  const box = {
    x: region.left * output.width + padX,
    y: region.top * output.height + padY,
    width: (region.right - region.left) * output.width - padX * 2,
    height: panelHeight - padY * 2
  };
  if (box.width < 80 || box.height < 80) throw new TextFitError("පෙළ ස්ථානය කුඩා වැඩියි. පෙළ ස්ථානය සකසන්න.");
  const headingPx = Math.round(panelHeight * heading);
  const fit = (target) => {
    const color = averageLuminance(ctx, target) > 145 ? TEXT_DARK : TEXT_LIGHT;
    const layout = fitText(ctx, text, target, minSize);
    return { layout, color };
  };
  let textBox;
  let fitted;
  if (!headingPx) {
    // No heading: centre the whole paragraph inside the panel.
    textBox = box;
    fitted = fit(box);
    drawAlignedText(ctx, textBox, fitted.layout, fitted.color, "center");
  } else {
    textBox = { x: box.x, y: box.y + headingPx, width: box.width, height: box.height - headingPx };
    fitted = fit(textBox);
    drawAnchoredText(ctx, textBox, fitted.layout, fitted.color, "center");
  }
  // The title artwork is the topmost layer, so it is never covered by text.
  if (titleImage && titleBox) bakeTitle(ctx, titleImage, titleBox, output.width, output.height, { outline: false });
  return { canvas: output, layout: fitted.layout, box: textBox, color: fitted.color };
}

/** Top-anchored lines: the paragraph starts just under the subject heading. */
function drawAnchoredText(ctx, box, layout, color, textAlign) {
  ctx.save();
  ctx.fillStyle = color;
  ctx.textAlign = textAlign;
  ctx.textBaseline = "alphabetic";
  const leading = (layout.lineHeight - layout.ascent - layout.descent) / 2;
  let baseline = box.y + leading + layout.ascent;
  const anchorX = textAlign === "left" ? box.x : box.x + box.width / 2;
  ctx.font = fontString(layout.size);
  for (const line of layout.lines) {
    if (line) ctx.fillText(line, anchorX, baseline);
    baseline += layout.lineHeight;
  }
  ctx.restore();
}

export function renderReceipt(templateCanvas, normalizedRegion, text, photo = null, options = null) {
  if (options && options.ai === true) return renderAiSheet(templateCanvas, normalizedRegion, text, options);
  if (options && options.header === true) return renderHeadered(templateCanvas, normalizedRegion, text, options);
  const region = normalizeRegion(normalizedRegion);
  const output = document.createElement("canvas");
  output.width = templateCanvas.width;
  output.height = templateCanvas.height;
  const ctx = output.getContext("2d", { willReadFrequently: true });
  ctx.drawImage(templateCanvas, 0, 0);

  let box = {
    x: region.left * output.width,
    y: region.top * output.height,
    width: (region.right - region.left) * output.width,
    height: (region.bottom - region.top) * output.height
  };
  if (box.width < 40 || box.height < 40) {
    throw new TextFitError("පෙළ ස්ථානය කුඩා වැඩියි");
  }
  // With a donor photo: find the largest photo/text split that still fits the
  // whole blessing inside the placeholder. Side-by-side is preferred; a stacked
  // layout is used when the placeholder is too narrow for a side photo.
  let textAlign = "center";
  let minTextSize = MIN_TEXT_SIZE;
  if (photo) {
    const plan = choosePhotoLayout(ctx, text, box);
    const ratio = plan ? plan.ratio : 0.16;
    if (plan && plan.kind === "top") {
      const photoHeight = box.height * ratio;
      drawDonorPhoto(ctx, photo, {
        x: box.x,
        y: box.y,
        width: box.width,
        height: photoHeight
      });
      box = plan.textBox;
      minTextSize = plan.minSize;
    } else {
      const photoWidth = box.width * ratio;
      drawDonorPhoto(ctx, photo, {
        x: box.x + box.width - photoWidth,
        y: box.y,
        width: photoWidth,
        height: box.height
      });
      box = plan ? plan.textBox : {
        x: box.x,
        y: box.y,
        width: box.width - photoWidth - Math.max(10, box.width * 0.03),
        height: box.height
      };
      if (plan) minTextSize = plan.minSize;
      textAlign = "left";
    }
  }
  ctx.save();
  ctx.beginPath();
  ctx.rect(box.x, box.y, box.width, box.height);
  ctx.clip();
  const color = averageLuminance(ctx, box) > 145 ? TEXT_DARK : TEXT_LIGHT;
  ctx.fillStyle = color;
  ctx.textAlign = textAlign;
  ctx.textBaseline = "alphabetic";
  const layout = fitText(ctx, text, box, minTextSize);
  const totalHeight = layout.height;
  const startY = box.y + (box.height - totalHeight) / 2;
  const leading = (layout.lineHeight - layout.ascent - layout.descent) / 2;
  let baseline = startY + leading + layout.ascent;
  const anchorX = textAlign === "left" ? box.x : box.x + box.width / 2;
  ctx.font = fontString(layout.size);
  for (const line of layout.lines) {
    if (line) ctx.fillText(line, anchorX, baseline);
    baseline += layout.lineHeight;
  }
  ctx.restore();
  return { canvas: output, layout, box, color };
}

/**
 * A canvas that was only ever used with `willReadFrequently` may be GPU backed;
 * exporting from it can silently hang in headless Chrome, so the export always
 * goes through a plain 2D copy.
 */
export function canvasToBlob(canvas, type = "image/png", quality) {
  return new Promise((resolve, reject) => {
    const flat = document.createElement("canvas");
    flat.width = canvas.width;
    flat.height = canvas.height;
    const ctx = flat.getContext("2d");
    if (!ctx) {
      reject(new Error("Canvas නොමැත"));
      return;
    }
    if (type === "image/jpeg" || type === "image/webp") {
      ctx.fillStyle = "#FFF9EE";
      ctx.fillRect(0, 0, flat.width, flat.height);
    }
    ctx.drawImage(canvas, 0, 0);
    flat.toBlob((blob) => {
      if (blob) resolve(blob);
      else reject(new Error("රූපය සැකසීමේ දෝෂයක්"));
    }, type, quality);
  });
}

export function canvasToJpegBlob(canvas, quality = 0.95) {
  const flat = document.createElement("canvas");
  flat.width = canvas.width;
  flat.height = canvas.height;
  const ctx = flat.getContext("2d");
  ctx.fillStyle = "#FFF9EE";
  ctx.fillRect(0, 0, flat.width, flat.height);
  ctx.drawImage(canvas, 0, 0);
  return canvasToBlob(flat, "image/jpeg", quality);
}

// The Android WebView wrapper exposes window.PnmAndroid so that saves and
// shares use the native file APIs instead of blob downloads.
export function nativeBridge() {
  const bridge = typeof window !== "undefined" ? window.PnmAndroid : null;
  return bridge && typeof bridge.saveFile === "function" ? bridge : null;
}

export function blobToBase64(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("ගොනුව කියවිය නොහැක"));
    reader.onload = () => resolve(String(reader.result).split(",")[1] || "");
    reader.readAsDataURL(blob);
  });
}

export function downloadBlob(blob, filename) {
  const bridge = nativeBridge();
  if (bridge) {
    blobToBase64(blob).then((data) => bridge.saveFile(data, filename, blob.type || "application/octet-stream"));
    return;
  }
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.rel = "noopener";
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 30000);
}

export function timestampName(extension) {
  const now = new Date();
  const pad = (value) => String(value).padStart(2, "0");
  return "Punyanumodana_" + now.getFullYear() + pad(now.getMonth() + 1) + pad(now.getDate()) +
    "_" + pad(now.getHours()) + pad(now.getMinutes()) + pad(now.getSeconds()) + "." + extension;
}