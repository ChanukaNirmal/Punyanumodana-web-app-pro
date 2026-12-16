/** Debug: does canvas.toBlob resolve in this headless Chrome? */
import { launch, sleep } from "./cdp.mjs";
import { startServer } from "./server.mjs";

const server = await startServer(8765);
const browser = await launch({ port: 9337 });
const page = await browser.newPage("http://127.0.0.1:8765/");
await sleep(1200);
const report = await page.evaluate(`(async () => {
  const out = [];
  const timed = (promise, label) => Promise.race([
    promise.then((v) => label + ':' + v),
    new Promise((r) => setTimeout(() => r(label + ':TIMEOUT'), 4000))
  ]);
  const plain = document.createElement('canvas');
  plain.width = 400; plain.height = 400;
  plain.getContext('2d').fillRect(0, 0, 400, 400);
  out.push(await timed(new Promise((r) => plain.toBlob((b) => r(b ? b.size : 'null'), 'image/png')), 'plain'));

  const freq = document.createElement('canvas');
  freq.width = 1800; freq.height = 2400;
  freq.getContext('2d', { willReadFrequently: true }).fillRect(0, 0, 100, 100);
  out.push(await timed(new Promise((r) => freq.toBlob((b) => r(b ? b.size : 'null'), 'image/jpeg', 0.94)), 'freq'));

  const copy = document.createElement('canvas');
  copy.width = freq.width; copy.height = freq.height;
  copy.getContext('2d').drawImage(freq, 0, 0);
  out.push(await timed(new Promise((r) => copy.toBlob((b) => r(b ? b.size : 'null'), 'image/jpeg', 0.94)), 'copy'));
  out.push(await timed(copy.convertToBlob ? copy.convertToBlob({ type: 'image/jpeg' }).then((b) => b.size) : Promise.resolve('no'), 'convert'));
  return out;
})()`);
console.log(report.join("\n"));
await browser.close();
server.kill();
process.exit(0);
