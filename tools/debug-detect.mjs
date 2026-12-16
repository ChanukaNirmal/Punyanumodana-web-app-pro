/** Debug: run detectPlaceholder on a given image. */
import { launch, sleep } from "./cdp.mjs";
import { startServer } from "./server.mjs";

const file = process.argv[2] || "tools/out/sheet.png";
const server = await startServer(8765);
const browser = await launch({ port: 9337 });
const page = await browser.newPage("http://127.0.0.1:8765/");
await sleep(1200);
const report = await page.evaluate(`(async () => {
  window.__pnmDetectDebug = [];
  const render = await import('/js/render.js');
  const detect = await import('/js/detect.js');
  const blob = await fetch(${JSON.stringify(file)}).then((r) => r.blob());
  const image = await render.imageFromFile(new File([blob], 'sheet.png', { type: 'image/png' }));
  const raw = render.rasterizeTemplate(image, false);
  return { size: [raw.width, raw.height], region: detect.detectPlaceholder(raw), candidates: window.__pnmDetectDebug };
})()`);
console.log(file, JSON.stringify(report));
await browser.close();
server.kill();
process.exit(0);
