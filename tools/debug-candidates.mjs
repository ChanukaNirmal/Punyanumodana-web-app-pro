/** Debug: print the detected region together with the scored candidates. */
import { launch, sleep } from "./cdp.mjs";
import { startServer } from "./server.mjs";

const file = process.argv[2] || "tools/out/sheet-grid.png";
const server = await startServer(8765);
const browser = await launch({ port: 9337 });
const page = await browser.newPage("http://127.0.0.1:8765/");
await sleep(1200);
const out = await page.evaluate(`(async () => {
  const render = await import('/js/render.js');
  const detect = await import('/js/detect.js');
  const blob = await fetch(${JSON.stringify(file)}).then((r) => r.blob());
  const image = await render.imageFromFile(new File([blob], 's.png', { type: 'image/png' }));
  const raw = render.rasterizeTemplate(image, false);
  const region = detect.detectPlaceholder(raw);
  return JSON.stringify({ region, choice: window.__pnmChoice, candidates: window.__pnmDetectDebug });
})()`);
console.log(out);
await browser.close();
server.kill();
process.exit(0);
