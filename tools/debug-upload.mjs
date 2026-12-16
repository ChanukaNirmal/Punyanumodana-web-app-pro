/** Debug: load the app, wait for the sheet to load, report state. */
import { launch, sleep } from "./cdp.mjs";
import { startServer } from "./server.mjs";

const server = await startServer(8765);
const browser = await launch({ port: 9337 });
const page = await browser.newPage("http://127.0.0.1:8765/");
page.on((message) => {
  if (message.method === "Runtime.consoleAPICalled") {
    console.log("[c]", message.params.args.map((a) => a.value ?? a.description).join(" "));
  }
  if (message.method === "Runtime.exceptionThrown") {
    const d = message.params.exceptionDetails;
    console.log("[exception]", (d.exception && d.exception.description) || d.text);
  }
});
await sleep(1500);
const notes = await page.evaluate(`(async () => {
  const input = document.getElementById('templateInput');
  const log = [];
  const stage = document.getElementById('templateStage');
  new MutationObserver((records) => {
    for (const r of records) log.push('attr ' + r.attributeName + ' on ' + (r.target && r.target.id) + ' = ' + (r.target && r.target.className));
  }).observe(document.documentElement, { attributes: true, subtree: true, attributeFilter: ['class'] });
  const response = await fetch('tools/out/sheet.png');
  const blob = await response.blob();
  const transfer = new DataTransfer();
  transfer.items.add(new File([blob], 'sheet.png', { type: 'image/png' }));
  input.files = transfer.files;
  input.dispatchEvent(new Event('change', { bubbles: true }));
  const poll = [];
  for (let i = 0; i < 10; i += 1) {
    await new Promise((r) => setTimeout(r, 300));
    poll.push(i + ':' + document.getElementById('templateStage').className);
  }
  log.push('poll ' + poll.join(' '));
  return log;
})()`);
console.log(notes.join("\n"));
await page.evaluate("document.getElementById('templateStage').scrollIntoView({block:'center'})");
await sleep(500);
await page.screenshot("tools/out/debug-upload.png");
await browser.close();
server.kill();
process.exit(0);
