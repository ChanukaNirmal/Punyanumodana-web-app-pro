/** Debug: run the exact upload sequence, then read state from a second call. */
import { launch, sleep } from "./cdp.mjs";
import { startServer } from "./server.mjs";

const server = await startServer(8765);
const browser = await launch({ port: 9337 });
const page = await browser.newPage("http://127.0.0.1:8765/");
page.on((message) => {
  if (message.method === "Runtime.exceptionThrown") {
    const d = message.params.exceptionDetails;
    console.log("[exception]", (d.exception && d.exception.description) || d.text);
  }
  if (message.method === "Runtime.consoleAPICalled") {
    console.log("[c]", message.params.args.map((a) => a.value ?? a.description).join(" "));
  }
  if (message.method === "Page.frameNavigated") console.log("navigated", message.params.frame.url);
});
await page.send("Page.enable");
await sleep(1500);
const sw = await page.evaluate(`(async () => {
  const regs = navigator.serviceWorker ? await navigator.serviceWorker.getRegistrations() : [];
  const cacheKeys = await caches.keys();
  const src = await fetch('js/app.js').then((r) => r.text());
  return {
    controlled: Boolean(navigator.serviceWorker && navigator.serviceWorker.controller),
    regs: regs.length,
    caches: cacheKeys.join(','),
    hasSync: src.includes('syncStageState'),
    hasTrace: src.includes('pnm ')
  };
})()`);
const hooked = await page.evaluate("Boolean(window.__pnmHooked)");
console.log(sw, 'hooked:', hooked);
await page.evaluate("window.__marker = 'first'");
const inside = await page.evaluate(`(async () => {
  const input = document.getElementById('templateInput');
  const response = await fetch('tools/out/sheet.png');
  const blob = await response.blob();
  const transfer = new DataTransfer();
  transfer.items.add(new File([blob], 'sheet.png', { type: 'image/png' }));
  input.files = transfer.files;
  const probe = [];
  const extra = () => probe.push('extra listener ran');
  input.addEventListener('change', extra);
  const handlerSrc = window.__pnmHandler || 'none';
  input.dispatchEvent(new Event('change', { bubbles: true }));
  await new Promise((r) => setTimeout(r, 3000));
  return [
    'steps=' + (window.__pnmSteps || 'none'),
    'picked=' + (window.__pnmPicked || 0),
    'error=' + (window.__pnmError || 'none'),
    'handler=' + handlerSrc,
    document.getElementById('templateStage').className + ' marker=' + window.__marker,
    'probe=' + probe.join(','),
    'toast=' + document.getElementById('toast').textContent,
    'status=' + document.getElementById('designStatus').textContent,
    'size=' + document.getElementById('templateSize').textContent,
    'files=' + input.files.length
  ].join(' | ');
})()`);
console.log("inside:", inside);
const after = await page.evaluate("document.getElementById('templateStage').className + ' marker=' + window.__marker");
console.log("after:", after);
await browser.close();
server.kill();
process.exit(0);
