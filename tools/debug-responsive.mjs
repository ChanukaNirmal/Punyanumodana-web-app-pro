/** Debug: does CDP evaluate stay responsive while the page is busy? */
import { launch, sleep } from "./cdp.mjs";
import { startServer } from "./server.mjs";

const server = await startServer(8765);
const browser = await launch({ port: 9337 });
const page = await browser.newPage("http://127.0.0.1:8765/");
await sleep(1200);

const probe = async (label) => {
  const started = Date.now();
  try {
    const value = await Promise.race([
      page.evaluate("document.title + '|' + document.readyState"),
      new Promise((r) => setTimeout(() => r("TIMEOUT"), 5000))
    ]);
    console.log(label, value, Date.now() - started + "ms");
  } catch (error) {
    console.log(label, "error", error.message, Date.now() - started + "ms");
  }
};

await probe("idle");
// Start the upload, but do not await it inside the same evaluation.
await page.send("Runtime.evaluate", {
  expression: `(() => {
    const input = document.getElementById('templateInput');
    return fetch('tools/out/sheet.png').then((r) => r.blob()).then((blob) => {
      const transfer = new DataTransfer();
      transfer.items.add(new File([blob], 'sheet.png', { type: 'image/png' }));
      input.files = transfer.files;
      input.dispatchEvent(new Event('change', { bubbles: true }));
      return 'fired';
    });
  })()`,
  returnByValue: true,
  awaitPromise: false
});
await probe("right after change");
await sleep(1000);
await probe("1s later");
await sleep(2000);
await probe("3s later");
const cls = await page.evaluate("document.getElementById('templateStage').className + ' steps=' + (window.__pnmSteps || '')");
console.log("state:", cls);
await browser.close();
server.kill();
process.exit(0);
