/**
 * Finds the appreciation-message placeholder inside a ChatGPT-designed sheet.
 *
 * The brief asks for one large, clean, ivory panel in the middle of the
 * artwork. Without that knowledge the sheet is scanned at low resolution:
 *
 *   1. a pale mask marks every pixel that is bright, low in saturation and
 *      warm, i.e. ivory / cream / light gold;
 *   2. the largest all-pale rectangles are found with a histogram sweep, so the
 *      panel is measured exactly rather than guessed from one starting point;
 *   3. each candidate is scored by its area and by how much ink (ornaments,
 *      photos, letters) it contains;
 *   4. the best clean rectangle is the placeholder. A sheet that turns out to be
 *      a grid of equal panels is reported with `align: "middle"`, so the
 *      blessing is centred instead of being given a heading.
 *
 * The result is returned as a 0..1 region with the same shape as custom
 * template regions, so render.js fits the Sinhala blessing inside it.
 */

const SCAN_WIDTH = 400;
const DEFAULT_REGION = { left: 0.05, top: 0.3, right: 0.95, bottom: 0.92 };
/** Rectangles thinner than this (share of the scan) are borders, not panels. */
const MIN_SIDE = 0.16;
/**
 * A paragraph needs a panel roughly portrait/sqware. Wide banners and tall
 * strips are decoration in these designs, never the reserved empty panel.
 */
const MIN_RATIO = 0.3;
const MAX_RATIO = 2.6;

function luminance(r, g, b) {
  return (r * 299 + g * 587 + b * 114) / 1000;
}

/** Pale pixels: cream / ivory / light gold, or pure white. */
function isPale(r, g, b) {
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const lum = luminance(r, g, b);
  if (lum >= 242 && max - min <= 26) return true;
  if (lum < 176) return false;
  if (max - min > 78) return false;
  // Warm tint (light gold, ivory) is fine; strong colour is not.
  return r >= g - 8 && g >= b - 12;
}

/**
 * @param {HTMLCanvasElement} canvas the template (already high resolution)
 * @returns {{left:number,top:number,right:number,bottom:number,found:boolean,align:"heading"|"middle"}}
 */
export function detectPlaceholder(canvas) {
  if (!canvas || canvas.width < 24 || canvas.height < 24) {
    return { ...DEFAULT_REGION, found: false, align: "heading" };
  }
  const width = SCAN_WIDTH;
  const height = Math.max(24, Math.round((canvas.height / canvas.width) * width));
  const small = document.createElement("canvas");
  small.width = width;
  small.height = height;
  const ctx = small.getContext("2d", { willReadFrequently: true });
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "medium";
  ctx.drawImage(canvas, 0, 0, width, height);
  let data;
  try {
    data = ctx.getImageData(0, 0, width, height).data;
  } catch (error) {
    return { ...DEFAULT_REGION, found: false, align: "heading" };
  }

  const pale = new Uint8Array(width * height);
  let paleCount = 0;
  for (let i = 0; i < width * height; i += 1) {
    const o = i * 4;
    const ok = isPale(data[o], data[o + 1], data[o + 2]) ? 1 : 0;
    pale[i] = ok;
    paleCount += ok;
  }
  if (paleCount < width * height * 0.05) {
    // Nothing ivory anywhere: the sheet has no empty panel to write in.
    return { ...DEFAULT_REGION, found: false, align: "heading" };
  }

  // Ink: a pale pixel close to a non-pale one (ornament, border, letter).
  const ink = dirtMap(pale, width, height, 2);
  const candidates = largestRectangles(pale, width, height, 6);

  const scored = [];
  for (const rect of candidates) {
    const area = (rect.w * rect.h) / (width * height);
    if (area < 0.08) continue;
    const ratio = rect.w / rect.h;
    if (ratio < MIN_RATIO || ratio > MAX_RATIO) continue;
    const dirt = dirtInside(ink, width, rect);
    const centreY = (rect.y + rect.h / 2) / height;
    // A placeholder sits below the heading strip drawn across the top.
    const topBias = centreY < 0.2 ? 0.55 : 1;
    scored.push({ rect, area, dirt, score: area * (1 - Math.min(1, dirt * 2.2)) * topBias });
  }
  if (!scored.length) {
    const fallback = fallbackRegion(pale, width, height);
    return { ...fallback, found: false, align: "heading" };
  }
  scored.sort((a, b) => b.score - a.score);
  const best = scored[0];
  if (best.dirt > 0.2) {
    const fallback = fallbackRegion(pale, width, height);
    return { ...fallback, found: false, align: "middle" };
  }

  // A grid of comparable panels means the design has no single reserved place.
  const rival = scored.find((item, index) => index > 0 &&
    !overlaps(item.rect, best.rect) &&
    (item.area >= best.area * 0.45 || item.area >= 0.06));
  const align = rival ? "middle" : "heading";
  // The highest scoring clean panel is the placeholder.
  const choice = best;

  // Padding: keep the blessing clear of the ornaments drawn at the edges.
  const padded = (rect) => {
    const padX = Math.max(2, Math.round(rect.w * 0.05));
    const padY = Math.max(2, Math.round(rect.h * 0.045));
    return {
      left: (rect.x + padX) / width,
      top: (rect.y + padY) / height,
      right: (rect.x + rect.w - padX) / width,
      bottom: (rect.y + rect.h - padY) / height
    };
  };
  // A second panel is offered in case the first is a banner too short for a
  // paragraph: the roomiest clean one wins.
  const room = (item) => Math.min(item.rect.w, item.rect.h) * Math.sqrt(item.area);
  const spare = scored
    .filter((item) => item !== choice && item.dirt <= 0.2)
    .sort((a, b) => room(b) - room(a))[0];
  const alternate = spare ? normalize(padded(spare.rect)) : null;
  return { ...normalize(padded(choice.rect)), found: true, align, alternate };
}

/**
 * When the best panel cannot hold the blessing (a short banner), the roomiest
 * clean panel is offered as the fallback `alternate` region.
 */
function overlaps(a, b) {
  const pad = 2;
  return a.x - pad < b.x + b.w && b.x - pad < a.x + a.w &&
    a.y - pad < b.y + b.h && b.y - pad < a.y + a.h;
}

/**
 * The largest all-pale rectangles, found with the classic histogram sweep: for
 * every row the height of the pale column above it is known, and the widest
 * rectangle ending at each cell is measured on a monotonic stack. The best
 * `limit` rectangles that do not restate the same area are returned.
 */
function largestRectangles(pale, width, height, limit) {
  const heights = new Uint16Array(width);
  const found = [];
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      heights[x] = pale[y * width + x] ? heights[x] + 1 : 0;
    }
    const stack = [];
    for (let x = 0; x <= width; x += 1) {
      const current = x < width ? heights[x] : 0;
      while (stack.length && heights[stack[stack.length - 1]] >= current) {
        const top = stack.pop();
        const h = heights[top];
        const start = stack.length ? stack[stack.length - 1] + 1 : 0;
        const w = x - start;
        if (h >= height * MIN_SIDE && w >= width * MIN_SIDE) {
          found.push({ x: start, y: y - h + 1, w, h });
        }
      }
      stack.push(x);
    }
  }
  found.sort((a, b) => b.w * b.h - a.w * a.h);
  const picked = [];
  for (const rect of found) {
    if (picked.some((other) => overlaps(other, rect) && other.w * other.h >= rect.w * rect.h * 0.9)) continue;
    picked.push(rect);
    if (picked.length >= limit) break;
  }
  return picked;
}

function normalize(region) {
  const clamp = (value) => Math.max(0, Math.min(1, value));
  const left = clamp(region.left);
  const top = clamp(region.top);
  const right = clamp(Math.max(region.right, left + 0.18));
  const bottom = clamp(Math.max(region.bottom, top + 0.08));
  if (right - left < 0.18 || bottom - top < 0.08) return { ...DEFAULT_REGION };
  return { left, top, right, bottom };
}

/** Distance (in pixels) from a pale pixel to the nearest non-pale pixel, capped. */
function dirtMap(pale, width, height, radius) {
  const dirt = new Uint8Array(width * height);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const index = y * width + x;
      if (!pale[index]) continue;
      let hit = 0;
      for (let dy = -radius; dy <= radius && !hit; dy += 1) {
        const ny = y + dy;
        if (ny < 0 || ny >= height) continue;
        for (let dx = -radius; dx <= radius; dx += 1) {
          if (!dx && !dy) continue;
          const nx = x + dx;
          if (nx < 0 || nx >= width) {
            hit = 1;
            break;
          }
          if (!pale[ny * width + nx]) {
            hit = 1;
            break;
          }
        }
      }
      dirt[index] = hit;
    }
  }
  return dirt;
}

function dirtInside(dirt, width, rect) {
  let total = 0;
  let inked = 0;
  for (let y = rect.y; y < rect.y + rect.h; y += 1) {
    for (let x = rect.x; x < rect.x + rect.w; x += 1) {
      total += 1;
      if (dirt[y * width + x]) inked += 1;
    }
  }
  return total ? inked / total : 1;
}

/**
 * When no clean rectangle is found, the pale rows are still a fair guide: the
 * widest band of mostly pale rows is the panel the design left empty.
 */
function fallbackRegion(pale, width, height) {
  let top = height;
  let bottom = 0;
  let paleTotal = 0;
  for (let y = 0; y < height; y += 1) {
    let count = 0;
    for (let x = 0; x < width; x += 1) {
      if (pale[y * width + x]) count += 1;
    }
    paleTotal += count;
    if (count > width * 0.4) {
      if (y < top) top = y;
      if (y > bottom) bottom = y;
    }
  }
  if (bottom - top < height * 0.12 || paleTotal < width * height * 0.2) {
    return { ...DEFAULT_REGION };
  }
  return normalize({
    left: 0.06,
    top: Math.max(0.2, top / height),
    right: 0.94,
    bottom: Math.min(0.97, (bottom + 1) / height)
  });
}
