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
  if (${JSON.stringify(variant)} === 'photo') {
    // A stand-in for the pinkama/construction photograph (slot 2).
    const sky = ctx.createLinearGradient(0, 0, 0, H);
    sky.addColorStop(0, '#BFD9F2'); sky.addColorStop(0.62, '#EAF3F8'); sky.addColorStop(1, '#C9D8A5');
    ctx.fillStyle = sky; ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = '#F4EFE3';
    ctx.fillRect(140, 620, 800, 420);
    ctx.fillStyle = '#8A6B46';
    ctx.beginPath(); ctx.moveTo(120, 620); ctx.lineTo(960, 620); ctx.lineTo(900, 540); ctx.lineTo(180, 540); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#7E5B3A';
    ctx.fillRect(500, 780, 90, 260);
    ctx.fillStyle = '#D5A021';
    ctx.beginPath(); ctx.arc(760, 700, 60, 0, Math.PI * 2); ctx.fill();
  } else if (${JSON.stringify(variant)} === 'grid') {
    panel(70, 400, 380, 560);
    panel(630, 400, 380, 560);
    panel(70, 1010, 940, 370);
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
