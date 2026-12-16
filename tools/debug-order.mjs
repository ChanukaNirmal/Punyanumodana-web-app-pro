/**
 * Debug: reproduce the flow order exactly (fill fields, then upload) and watch
 * the busy overlay plus the sheet state over time.
 */
import { spawn } from "node:child_process";
import { join, resolve } from "node:path";
import { launch, sleep } from "./cdp.mjs";

const root = resolve(".");
const port = 8765;
const server = spawn(process.execPath, [join(root, "tools", "serve.mjs"), root, String(port)], { stdio: "ignore" });
const finish = (code) => {
  try { server.kill(); } catch (error) { /* ignore */ }
  process.exit(code);
};

const browser = await launch({ port: 9337, url: "about:blank" });
const page = await browser.newPage("http://127.0.0.1:" + port + "/");
page.on((message) => {
  if (message.method === "Runtime.exceptionThrown") {
    const d = message.params.exceptionDetails;
    console.log("[exception]", ((d.exception && d.exception.description) || d.text).slice(0, 300));
  }
});
await sleep(1500);

await page.evaluate(`(() => {
  const type = (id, value) => {
    const el = document.getElementById(id);
    el.value = value;
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
  };
  type('eventTopic', 'බෝධිඝරය ඉදිකිරීමට උපකාරී වූ ධායක පින්වතුන් අමතක නොකරමු');
  type('donorName', 'චනුක ප්‍රදීප්');
  type('donation', 'රුපියල් 5000/=');
  type('eventDate', '2026-02-18');
  return true;
})()`);

await page.evaluate(`(async () => {
  const input = document.getElementById('templateInput');
  const blob = await fetch('tools/out/sheet.png').then((r) => r.blob());
  const transfer = new DataTransfer();
  transfer.items.add(new File([blob], 'sheet.png', { type: 'image/png' }));
  input.files = transfer.files;
  input.dispatchEvent(new Event('change', { bubbles: true }));
  return true;
})()`);

for (let i = 1; i <= 10; i += 1) {
  await sleep(500);
  const probe = await page.evaluate(`(() => ({
    busy: document.getElementById('busy').hidden ? 'idle' : document.getElementById('busyText').textContent,
    stage: document.getElementById('templateStage').className,
    size: document.getElementById('templateSize').textContent,
    toast: document.getElementById('toast').textContent
  }))()`);
  console.log(i, JSON.stringify(probe));
}
await browser.close();
finish(0);
