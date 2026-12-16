/**
 * Draw a stand-in for a ChatGPT-made sheet: a portrait poster with a heading at
 * the top and one large empty ivory panel underneath (the placeholder).
 *
 *   node tools/fixture.mjs <out.png> [variant]
 * variants: "panel" (one big panel), "grid" (three panels)
 */
import { writeFileSync } from "node:fs";
import { launch, sleep } from "./cdp.mjs";

const out = process.argv[2] || "tools/out/sheet.png";
const variant = process.argv[3] || "panel";
const browser = await launch({ port: 9338 });
const page = await browser.newPage("about:blank");
const dataUrl = await page.evaluate(`(() => {
  const W = 1080, H = 1440;
  const canvas = document.createElement('canvas');
  canvas.width = W; canvas.height = H;
  const ctx = canvas.getContext('2d');
  const bg = ctx.createLinearGradient(0, 0, 0, H);
  bg.addColorStop(0, '#7A1F1B'); bg.addColorStop(1, '#5A1414');
  ctx.fillStyle = bg; ctx.fillRect(0, 0, W, H);
  // gold border
  ctx.strokeStyle = '#D5A021'; ctx.lineWidth = 10;
  ctx.strokeRect(30, 30, W - 60, H - 60);
  // heading art
  ctx.fillStyle = '#F3C34A';
  ctx.font = 'bold 74px serif'; ctx.textAlign = 'center';
  ctx.fillText('පුණ්‍යානුමෝදනා', W / 2, 200);
  ctx.fillStyle = 'rgba(255,248,232,0.85)';
  ctx.font = '26px serif';
  ctx.fillText('පිං අනුමෝදන් වේවා', W / 2, 250);
  // lotus-ish ornament
  ctx.beginPath(); ctx.arc(W / 2, 320, 26, 0, Math.PI * 2);
  ctx.fillStyle = '#E9C46A'; ctx.fill();
  const panel = (x, y, w, h) => {
    ctx.fillStyle = '#FFFBF1';
    ctx.fillRect(x, y, w, h);
    ctx.strokeStyle = 'rgba(181,134,26,0.75)'; ctx.lineWidth = 4;
    ctx.strokeRect(x, y, w, h);
  };
  if (${JSON.stringify(variant)} === 'grid') {
    panel(70, 400, 440, 460);
    panel(570, 400, 440, 460);
    panel(70, 920, 940, 420);
  } else {
    panel(80, 400, 920, 940);
  }
  return canvas.toDataURL('image/png');
})()`);
const base64 = String(dataUrl).replace(/^data:image\/png;base64,/, "");
writeFileSync(out, Buffer.from(base64, "base64"));
await sleep(100);
await browser.close();
console.log("wrote", out);
