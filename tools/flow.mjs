/**
 * End-to-end check of the ChatGPT-sheet flow in headless Chrome.
 *
 *   node tools/flow.mjs [sheet.png]
 *
 * 1. fills the topic + donor fields,
 * 2. loads a stand-in ChatGPT sheet through "Screenshot upload",
 * 3. drags / resizes the title with real pointer events,
 * 4. generates the blessing and saves screenshots of each stage.
 */
import { spawn } from "node:child_process";
import { mkdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { launch, sleep } from "./cdp.mjs";

const root = resolve(".");
const out = join(root, "tools", "out");
mkdirSync(out, { recursive: true });
const sheet = resolve(process.argv[2] || join(out, "sheet.png"));
const port = 8765;

const server = spawn(process.execPath, [join(root, "tools", "serve.mjs"), root, String(port)], { stdio: "ignore" });

function finish(code) {
  try { server.kill(); } catch (error) { /* ignore */ }
  process.exit(code);
}

const browser = await launch({ port: 9337, url: "about:blank" });
process.on("exit", () => {
  try { browser.child.kill(); } catch (error) { /* ignore */ }
});

const log = [];
try {
  await sleep(400);
  const page = await browser.newPage("http://127.0.0.1:" + port + "/");
  page.on((message) => {
    if (message.method === "Runtime.consoleAPICalled") {
      log.push("[" + message.params.type + "] " + message.params.args.map((a) => a.value ?? a.description ?? a.type).join(" "));
    }
    if (message.method === "Runtime.exceptionThrown") {
      const details = message.params.exceptionDetails;
      const text = (details.exception && details.exception.description) || details.text;
      log.push("[exception] " + String(text).slice(0, 800));
    }
  });
  await page.evaluate("new Promise((r) => setTimeout(r, 1200))");

  // 1. The topic and the donor fields.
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

  // Both references are required: the donor's photo (slot 1) and the
  // pinkama/construction's (slot 2).
  await page.evaluate(`(async () => {
    const input = document.getElementById('refInput');
    const blob = await fetch('tools/out/ref.png').then((r) => r.blob());
    const pick = async (slot) => {
      document.querySelector('.ref-pick[data-slot="' + slot + '"]').click();
      const transfer = new DataTransfer();
      transfer.items.add(new File([blob], 'ref.png', { type: 'image/png' }));
      input.files = transfer.files;
      input.dispatchEvent(new Event('change', { bubbles: true }));
      await new Promise((r) => setTimeout(r, 300));
    };
    await pick('donor');
    await pick('primary');
    return true;
  })()`);
  await page.waitFor("document.getElementById('refsCard').classList.contains('is-ready')", 20000);

  // 2. Upload the stand-in sheet (through the page, the way a file picker does).
  await page.evaluate(`(async () => {
    const input = document.getElementById('templateInput');
    const response = await fetch(${JSON.stringify("tools/out/" + sheet.split(/[\\\\/]/).pop())});
    const blob = await response.blob();
    const transfer = new DataTransfer();
    transfer.items.add(new File([blob], 'sheet.png', { type: blob.type || 'image/png' }));
    input.files = transfer.files;
    input.dispatchEvent(new Event('change', { bubbles: true }));
    return true;
  })()`);
  try {
    await page.waitFor("document.getElementById('templateStage').classList.contains('has-sheet')", 15000);
  } catch (error) {
    const state = await page.evaluate(`(() => ({
      toast: document.getElementById('toast').textContent,
      status: document.getElementById('designStatus').textContent,
      size: document.getElementById('templateSize').textContent,
      classes: document.getElementById('templateStage').className,
      files: document.getElementById('templateInput').files.length
    }))()`);
    console.error("upload failed", JSON.stringify(state));
    throw error;
  }
  await page.evaluate("document.getElementById('templateStage').scrollIntoView({block:'start'})");
  await sleep(600);
  await page.screenshot(join(out, "flow-1-loaded.png"));

  const stageInfo = await page.evaluate(`(() => {
    const canvas = document.getElementById('templatePreview');
    const rect = canvas.getBoundingClientRect();
    const box = document.getElementById('titleBox').getBoundingClientRect();
    return { canvas: { w: rect.width, h: rect.height, x: rect.x, y: rect.y }, box: { w: box.width, h: box.height, x: box.x, y: box.y },
      meta: document.getElementById('titleMeta').textContent, size: document.getElementById('templateSize').textContent };
  })()`);
  console.log("stage", JSON.stringify(stageInfo));

  // 3. Drag the title down a little, then resize it from its lower-right grip.
  const cx = stageInfo.box.x + stageInfo.box.w / 2;
  const cy = stageInfo.box.y + stageInfo.box.h / 2;
  await page.mouse("mousePressed", cx, cy, { buttons: 1 });
  for (let i = 1; i <= 6; i += 1) {
    await page.mouse("mouseMoved", cx, cy + i * 12, { buttons: 1 });
  }
  await page.mouse("mouseReleased", cx, cy + 72);
  await sleep(400);

  const boxRect = await page.evaluate("(() => { const r = document.getElementById('titleBox').getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height }; })()");
  const grip = await page.evaluate("(() => { const r = document.querySelector('#titleBox .title-grip').getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })()");
  await page.mouse("mousePressed", grip.x, grip.y, { buttons: 1 });
  for (let i = 1; i <= 6; i += 1) {
    await page.mouse("mouseMoved", grip.x + i * 8, grip.y + i * 5, { buttons: 1 });
  }
  await page.mouse("mouseReleased", grip.x + 48, grip.y + 30);
  await sleep(500);
  const resized = await page.evaluate("(() => { const r = document.getElementById('titleBox').getBoundingClientRect(); return { w: r.width, x: r.x, y: r.y }; })()");
  console.log("title moved", JSON.stringify(boxRect), "resized", JSON.stringify(resized));
  await page.screenshot(join(out, "flow-2-title.png"));

  // 4. The blessing. Scroll the button into view first: the stage sits far
  // below it, and a click needs the button to be the element at that point.
  for (let attempt = 0; attempt < 12; attempt += 1) {
    const y = await page.evaluate("document.getElementById('generateBtn').getBoundingClientRect().y");
    if (y > 60 && y < 700) break;
    await page.evaluate("document.getElementById('generateBtn').scrollIntoView({ block: 'center' })");
    await sleep(400);
  }
  const hit = await page.evaluate(`(() => {
    const rect = document.getElementById('generateBtn').getBoundingClientRect();
    const top = document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2);
    return { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2, onTarget: Boolean(top && top.closest('#generateBtn')) };
  })()`);
  if (!hit.onTarget) throw new Error("generateBtn is not reachable at " + JSON.stringify(hit));
  // A pointer press only focuses the button in headless Chrome, so the click is
  // dispatched through the page, exactly what a tap ends up doing.
  await page.send("Runtime.evaluate", { expression: "document.getElementById('generateBtn').click()", returnByValue: false, awaitPromise: false });
  console.log("clicked generate");
  for (let tick = 1; tick <= 12; tick += 1) {
    await sleep(2500);
    try {
      const probe = await page.evaluate(`(() => ({
        done: !document.getElementById('resultView').hidden || !document.getElementById('generateError').hidden,
        busy: document.getElementById('busy').hidden ? 'idle' : document.getElementById('busyText').textContent,
        error: document.getElementById('generateError').hidden ? '' : document.getElementById('generateError').textContent
      }))()`);
      console.log("tick", tick, JSON.stringify(probe));
      if (probe.done) break;
    } catch (error) {
      console.log("tick", tick, "probe failed:", error.message);
      break;
    }
  }
  await page.waitFor("!document.getElementById('resultView').hidden || !document.getElementById('generateError').hidden", 10000);
  const result = await page.evaluate(`(() => ({
    error: document.getElementById('generateError').hidden ? '' : document.getElementById('generateError').textContent,
    info: document.getElementById('resultInfo').textContent,
    shown: !document.getElementById('resultView').hidden
  }))()`);
  if (result.error || !result.shown) throw new Error("generation failed: " + JSON.stringify(result));
  console.log("result", JSON.stringify(result));
  await page.evaluate("document.getElementById('resultView').scrollIntoView({block:'start'})");
  await sleep(500);
  await page.screenshot(join(out, "flow-3-result.png"));

  console.log(log.length ? log.join("\n") : "(no console output)");
  await browser.close();
  finish(0);
} catch (error) {
  console.error(error.message);
  try {
    const state = await page.evaluate(`(() => ({
      errorText: document.getElementById('generateError').textContent,
      errorHidden: document.getElementById('generateError').hidden,
      toast: document.getElementById('toast').textContent,
      busyText: document.getElementById('busyText').textContent,
      busyHidden: document.getElementById('busy').hidden
    }))()`);
    console.error("state", JSON.stringify(state));
  } catch (inner) { /* ignore */ }
  console.log(log.join("\n"));
  try { await page.screenshot(join(out, "flow-fail.png")); } catch (inner) { /* ignore */ }
  try { await browser.close(); } catch (inner) { /* ignore */ }
  finish(1);
}
