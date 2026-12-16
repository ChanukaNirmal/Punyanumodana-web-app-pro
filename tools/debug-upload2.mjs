/** Debug: step markers through the upload, polled from outside. */
import { launch, sleep } from "./cdp.mjs";
import { startServer } from "./server.mjs";

const mode = process.argv[2] || "awaited";

const server = await startServer(8765);
const browser = await launch({ port: 9337 });
const page = await browser.newPage("http://127.0.0.1:8765/");
await sleep(1500);

const upload = `(() => {
  const input = document.getElementById('templateInput');
  return fetch('tools/out/sheet.png').then((r) => r.blob()).then((blob) => {
    const transfer = new DataTransfer();
    transfer.items.add(new File([blob], 'sheet.png', { type: 'image/png' }));
    input.files = transfer.files;
    input.dispatchEvent(new Event('change', { bubbles: true }));
    return 'fired';
  });
})()`;

if (mode === "awaited") {
  await page.send("Runtime.evaluate", { expression: upload, returnByValue: true, awaitPromise: true });
  console.log("upload promise settled");
}

for (let i = 1; i <= 8; i += 1) {
  await sleep(700);
  const probe = await page.evaluate(`(() => ({
    steps: window.__pnmSteps || '-',
    stage: document.getElementById('templateStage').className,
    busy: document.getElementById('busy').hidden ? 'idle' : document.getElementById('busyText').textContent,
    toast: document.getElementById('toast').textContent
  }))()`);
  console.log(i, JSON.stringify(probe));
}
await browser.close();
server.kill();
process.exit(0);
