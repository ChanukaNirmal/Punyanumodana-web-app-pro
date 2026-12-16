/** Debug: run the sheet pipeline through the modules directly in the page. */
import { launch, sleep } from "./cdp.mjs";
import { startServer } from "./server.mjs";

const server = await startServer(8765);
const browser = await launch({ port: 9337 });
const page = await browser.newPage("http://127.0.0.1:8765/");
await sleep(1200);
const report = await page.evaluate(`(async () => {
  const render = await import('/js/render.js');
  const detect = await import('/js/detect.js');
  const ai = await import('/js/ai.js');
  const out = [];
  const timed = (promise, label) => Promise.race([
    promise.then((v) => label + ':' + v),
    new Promise((r) => setTimeout(() => r(label + ':TIMEOUT'), 5000))
  ]);
  const blob = await fetch('tools/out/sheet.png').then((r) => r.blob());
  const image = await render.imageFromFile(new File([blob], 'sheet.png', { type: 'image/png' }));
  out.push('image ' + image.naturalWidth + 'x' + image.naturalHeight);
  const raw = render.rasterizeTemplate(image, false);
  out.push('raw ' + raw.width + 'x' + raw.height);
  const found = detect.detectPlaceholder(raw);
  out.push('found ' + JSON.stringify(found));
  const composed = ai.composeTemplate(raw, found);
  out.push('composed ' + composed.canvas.width + 'x' + composed.canvas.height + ' band ' + composed.band);
  out.push(await timed(render.canvasToBlob(composed.canvas, 'image/jpeg', 0.94).then((b) => b.size), 'blob'));
  out.push(await timed(render.canvasToBlob(raw, 'image/jpeg', 0.94).then((b) => b.size), 'rawblob'));
  return out;
})()`);
console.log(report.join("\n"));
await browser.close();
server.kill();
process.exit(0);
