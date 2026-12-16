/** Debug: call renderAiSheet with the alternate region and inspect pixels. */
import { launch, sleep } from "./cdp.mjs";
import { startServer } from "./server.mjs";

const file = process.argv[2] || "tools/out/sheet-grid.png";
const server = await startServer(8765);
const browser = await launch({ port: 9337 });
const page = await browser.newPage("http://127.0.0.1:" + port + "/");
await sleep(1200);
const out = await page.evaluate(`(async () => {
  const render = await import('/js/render.js');
  const detect = await import('/js/detect.js');
  const blob = await fetch(${JSON.stringify(file)}).then((r) => r.blob());
  const image = await render.imageFromFile(new File([blob], 's.png', { type: 'image/png' }));
  const raw = render.rasterizeTemplate(image, false);
  const found = detect.detectPlaceholder(raw);
  const attempt = (region) => {
    try {
      const out = render.renderReceipt(raw, region, 'චනුක ප්‍රදීප් මහතා රුපියල් 5000/= දායක විය. මෙම පින් අනුමෝදන් වේවා.', null, {
        header: false, ai: true, align: 'middle', topicTopRatio: 0, titleBox: null, titleImage: null, topic: 'බෝධිඝරය ඉදිකිරීම'
      });
      const px = out.canvas.getContext('2d').getImageData(10, 10, 1, 1).data;
      return { ok: true, size: out.canvas.width + 'x' + out.canvas.height, px: [px[0], px[1], px[2]], lines: out.layout.lines.length, font: out.layout.size };
    } catch (error) {
      return { ok: false, error: error.message };
    }
  };
  return JSON.stringify({ found, primary: attempt(found.region), alternate: found.alternate ? attempt(found.alternate) : null });
})()`);
console.log(out);
await browser.close();
server.kill();
process.exit(0);
