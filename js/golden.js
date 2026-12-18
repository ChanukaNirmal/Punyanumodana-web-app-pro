/**
 * Constants that describe the "Golden Merit" poster design the ChatGPT prompt
 * asks for. The poster ChatGPT returns follows this layout, so the title and
 * the paragraph start in the right place:
 *
 *   - assets/golden-style-ref.jpg is the design reference sent with the prompt;
 *   - GOLDEN_TITLE_BOX is where the title sits inside the maroon banner;
 *   - GOLDEN_REGION is the writing area of the large ivory panel.
 */

export const GOLDEN_STYLE_REF_URL = "assets/golden-style-ref.jpg";

/**
 * Where the "පුණ්‍යානුමෝදනා" title starts: inside the maroon banner (shares of
 * the sheet; the title artwork is 1331 x 319, so its height follows its width).
 * The user can drag and resize it afterwards.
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
