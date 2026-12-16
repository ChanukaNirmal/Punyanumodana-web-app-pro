/** Debug: generate a card from a sheet and save it as a PNG. */
import { spawn } from "node:child_process";
import { writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { launch, sleep } from "./cdp.mjs";

const root = resolve(".");
const sheet = process.argv[2] || "tools/out/sheet-grid.png";
const target = process.argv[3] || "tools/out/grid-result.png";
const port = 8765;
const server = spawn(process.execPath, [join(root, "tools", "serve.mjs"), root, String(port)], { stdio: "ignore" });
const finish = (code) => {
  try { server.kill(); } catch (error) { /* ignore */ }
  process.exit(code);
};

const browser = await launch({ port: 9337, url: "about:blank" });
const page = await browser.newPage("http://127.0.0.1:" + port + "/");
await sleep(1500);
await page.evaluate(`(() => {
  const type = (id, value) => {
    const el = document.getElementById(id);
    el.value = value;
    el.dispatchEvent(new Event('input', { bubbles: true }));
  };
  type('eventTopic', 'බෝධිඝරය ඉදිකිරීමට උපකාරී වූ ධායක පින්වතුන්');
  type('donorName', 'චනුක ප්‍රදීප්');
  type('donation', 'රුපියල් 5000/=');
  return true;
})()`);
await page.evaluate(`(async () => {
  const input = document.getElementById('refInput');
  const blob = await fetch('tools/out/ref.png').then((r) => r.blob());
  const transfer = new DataTransfer();
  transfer.items.add(new File([blob], 'ref.png', { type: 'image/png' }));
  input.files = transfer.files;
  input.dispatchEvent(new Event('change', { bubbles: true }));
  return true;
})()`);
await sleep(1500);
await page.evaluate(`(async () => {
  const input = document.getElementById('templateInput');
  const blob = await fetch(${JSON.stringify(sheet)}).then((r) => r.blob());
  const transfer = new DataTransfer();
  transfer.items.add(new File([blob], 'sheet.png', { type: 'image/png' }));
  input.files = transfer.files;
  input.dispatchEvent(new Event('change', { bubbles: true }));
  return true;
})()`);
await page.waitFor("document.getElementById('templateStage').classList.contains('has-sheet')", 20000);
await page.send("Runtime.evaluate", { expression: "document.getElementById('generateBtn').click()", returnByValue: false, awaitPromise: false });
await sleep(3000);
const info = await page.evaluate(`(() => ({
  error: document.getElementById('generateError').hidden ? '' : document.getElementById('generateError').textContent,
  shown: !document.getElementById('resultView').hidden,
  pick: window.__pnmPick || null,
  join: window.__pnmJoin || null,
  size: document.getElementById('resultCanvas').width + 'x' + document.getElementById('resultCanvas').height
}))()`);
console.log(JSON.stringify(info));
const probe = await page.evaluate(`(async () => {
  const data = ${JSON.stringify(sheet)};
  const report = {};
  const canvas = document.getElementById('templatePreview');
  report.preview = canvas.width + 'x' + canvas.height;
  const px = canvas.getContext('2d').getImageData(10, 10, 1, 1).data;
  report.previewPixel = [px[0], px[1], px[2]];
  return report;
})()`);
console.log("probe", JSON.stringify(probe));
if (!info.shown) { await browser.close(); finish(1); }
const dataUrl = await page.evaluate("document.getElementById('resultCanvas').toDataURL('image/png')");
writeFileSync(target, Buffer.from(String(dataUrl).replace(/^data:image\/png;base64,/, ""), "base64"));
console.log("wrote", target);
await browser.close();
finish(0);
