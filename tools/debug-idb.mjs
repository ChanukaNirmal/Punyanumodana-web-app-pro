/** Debug: probe IndexedDB put/transaction behaviour in the app page. */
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
});
await sleep(1500);
const report = await page.evaluate(`(async () => {
  const out = [];
  const withTimeout = (promise, ms, label) => Promise.race([
    promise.then((v) => label + ' ok ' + (v && v.constructor && v.constructor.name)),
    new Promise((r) => setTimeout(() => r(label + ' TIMEOUT'), ms))
  ]);
  const open = () => new Promise((resolve, reject) => {
    const req = indexedDB.open('punyanumodana-web', 1);
    req.onupgradeneeded = () => { const db = req.result; if (!db.objectStoreNames.contains('files')) db.createObjectStore('files'); };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  const db = await open();
  out.push('names ' + [...db.objectStoreNames].join(','));
  const blob = new Blob([new Uint8Array(1000)], { type: 'image/jpeg' });
  out.push(await withTimeout(new Promise((resolve, reject) => {
    const tx = db.transaction('files', 'readwrite');
    tx.oncomplete = () => resolve('tx complete');
    tx.onerror = () => reject(tx.error);
    tx.objectStore('files').put(blob, 'probe');
  }), 4000, 'put'));
  out.push(await withTimeout(new Promise((resolve, reject) => {
    const tx = db.transaction('files', 'readwrite');
    tx.oncomplete = () => resolve('delete complete');
    tx.objectStore('files').delete('probe');
  }), 4000, 'delete'));
  db.close();
  out.push('persist ' + (await navigator.storage.persisted()) + ' quota ' + (await navigator.storage.estimate().catch(() => 'n/a')).quota);
  try { localStorage.setItem('pnm.probe', '1'); localStorage.removeItem('pnm.probe'); out.push('localStorage ok'); } catch (e) { out.push('localStorage blocked ' + e.message); }
  return out;
})()`);
console.log(report.join("\n"));
await browser.close();
server.kill();
process.exit(0);
