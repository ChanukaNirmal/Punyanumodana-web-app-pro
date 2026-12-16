/**
 * Debug: what runs between loading the sheet and generating the blessing?
 * Replays the flow test step by step and prints the overlay state at each step.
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
    console.log("[exception]", ((d.exception && d.exception.description) || d.text).slice(0, 400));
  }
  if (message.method === "Runtime.consoleAPICalled") {
    console.log("[" + message.params.type + "]", message.params.args.map((a) => a.value ?? a.description).join(" ").slice(0, 300));
  }
});
await sleep(1500);
await page.send("Runtime.evaluate", {
  expression: `(() => {
    window.addEventListener('unhandledrejection', (event) => {
      window.__pnmRejection = String((event.reason && (event.reason.stack || event.reason.message)) || event.reason);
    });
    return true;
  })()`,
  returnByValue: true
});

const snapshot = async (label) => {
  const probe = await page.evaluate(`(() => ({
    busy: document.getElementById('busy').hidden ? 'idle' : document.getElementById('busyText').textContent,
    markers: window.__pnmSteps || '-',
    design: window.__pnmDesign || '-',
    gen: window.__pnmGen || '-',
    rejected: window.__pnmRejection || '-',
    dialogOpen: Boolean(document.querySelector('dialog[open]')),
    stage: document.getElementById('templateStage').className
  }))()`);
  const fields = await page.evaluate(`(() => ({
    topic: document.getElementById('eventTopic').value.slice(0, 20),
    name: document.getElementById('donorName').value,
    donation: document.getElementById('donation').value,
    gender: (document.querySelector('input[name=gender]:checked') || {}).value || null,
    genderCount: document.querySelectorAll('input[name=gender]').length,
    topicError: document.getElementById('topicError').hidden ? '' : document.getElementById('topicError').textContent,
    nameError: document.getElementById('nameError').hidden ? '' : document.getElementById('nameError').textContent,
    donationError: document.getElementById('donationError').hidden ? '' : document.getElementById('donationError').textContent,
    generateError: document.getElementById('generateError').hidden ? '' : document.getElementById('generateError').textContent
  }))()`);
  console.log(label, JSON.stringify(probe), "fields", JSON.stringify(fields));
};

await snapshot("boot");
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
  document.getElementById('genderMale').click();
  return true;
})()`);
await snapshot("fields typed");

await page.evaluate(`(async () => {
  const input = document.getElementById('templateInput');
  const blob = await fetch('tools/out/sheet.png').then((r) => r.blob());
  const transfer = new DataTransfer();
  transfer.items.add(new File([blob], 'sheet.png', { type: 'image/png' }));
  input.files = transfer.files;
  input.dispatchEvent(new Event('change', { bubbles: true }));
  return true;
})()`);
await snapshot("upload fired");
for (let i = 1; i <= 4; i += 1) {
  await sleep(600);
  await snapshot("after upload +" + i);
}

await page.evaluate("location.hash = '#detailCard'");
await sleep(300);
for (let i = 0; i < 12; i += 1) {
  const y = await page.evaluate("(() => { const r = document.getElementById('generateBtn').getBoundingClientRect(); return r.y; })()");
  if (y > 60 && y < 700) break;
  await page.evaluate("document.getElementById('generateBtn').scrollIntoView({ block: 'center' })");
  await sleep(400);
}
const hit = await page.evaluate(`(() => {
  const button = document.getElementById('generateBtn');
  const rect = button.getBoundingClientRect();
  const x = rect.x + rect.width / 2;
  const y = rect.y + rect.height / 2;
  const top = document.elementFromPoint(x, y);
  return {
    rect: { x: Math.round(rect.x), y: Math.round(rect.y), w: Math.round(rect.width) },
    hitTag: top ? top.tagName + '#' + top.id : null,
    topIsButton: Boolean(top && top.closest('#generateBtn')),
    busyHidden: document.getElementById('busy').hidden
  };
})()`);
console.log("hit test", JSON.stringify(hit));
// Dispatch the click from a plain (non-promise) evaluation, the way a tap does.
await page.send("Runtime.evaluate", { expression: "document.getElementById('generateBtn').click()", returnByValue: false, awaitPromise: false });
console.log("clicked");
await sleep(1500);
const immediate = await page.evaluate("window.__pnmGen || '-'");
console.log("gen markers after 1.5s:", immediate);
for (let i = 1; i <= 3; i += 1) {
  await sleep(1000);
  const tick = await page.evaluate(`(() => ({ gen: window.__pnmGen, n: window.__pnmN || 0,
    busy: document.getElementById('busy').hidden ? 'idle' : document.getElementById('busyText').textContent,
    error: document.getElementById('generateError').hidden ? '' : document.getElementById('generateError').textContent }))()`);
  console.log("t+" + i + "s", JSON.stringify(tick));
}
// Read the marker through a brand new isolated world of the main frame.
const other = await page.send("Page.createIsolatedWorld", { frameId: await page.send("Page.getFrameTree").then((r) => r.frameTree.frame.id), worldName: "probe" });
const probe = await page.send("Runtime.evaluate", { expression: "window.__pnmGen", contextId: other.executionContextId, returnByValue: true });
console.log("isolated world sees:", JSON.stringify(probe.result));
const variants = {};
for (const [label, params] of [
  ["plain", { returnByValue: true }],
  ["awaited", { returnByValue: true, awaitPromise: true }],
  ["gesture", { returnByValue: true, awaitPromise: true, userGesture: true }]
]) {
  const r = await page.send("Runtime.evaluate", { expression: "window.__pnmGen + '|' + (typeof window.__pnmN)", ...params });
  variants[label] = r.result.value;
}
console.log("variants:", JSON.stringify(variants));
const direct = await page.evaluate(`(async () => {
  if (!window.__pnmDbg) return 'no debug hook';
  const quota = window.__pnmDbg.canGenerate();
  const state = window.__pnmDbg.state;
  return { quota, sheet: Boolean(state.sheet), region: state.region };
})()`);
console.log("direct check:", JSON.stringify(direct));
await page.send("Runtime.evaluate", { expression: "window.__pnmDbg.proceed().then(() => { window.__pnmDirect = 'ok'; }, (e) => { window.__pnmDirect = 'fail:' + (e && e.message); })", awaitPromise: false, returnByValue: false });
await sleep(1500);
console.log("after direct proceed:", await page.evaluate("(window.__pnmGen || '') + ' direct=' + (window.__pnmDirect || '-')"));
await page.evaluate("document.getElementById('resultView').scrollIntoView({ block: 'start' })");
await sleep(500);
await page.screenshot("tools/out/debug-generate.png");
const frameTree = await page.send("Page.getFrameTree");
console.log("frame tree:", JSON.stringify(frameTree.frameTree).slice(0, 500));
const targets = await page.browser.conn.send("Target.getTargets");
console.log("targets:", targets.targetInfos.map((t) => t.type + ":" + t.url).join(" | "));
const probeRaw = await page.send("Runtime.evaluate", { expression: "location.href", returnByValue: true });
console.log("evaluate url:", JSON.stringify(probeRaw.result.value));
await browser.close();
finish(0);
await sleep(400);
await snapshot("right after click");
for (let i = 1; i <= 8; i += 1) {
  await sleep(600);
  await snapshot("gen +" + i);
}
await browser.close();
finish(0);
