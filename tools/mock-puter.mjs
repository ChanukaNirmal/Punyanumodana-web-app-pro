/**
 * Stand-in for the Puter.js CDN (https://js.puter.com/v2/) for local tests.
 *
 * It exposes the same `window.puter.ai.txt2img(prompt, options)` shape. It
 * records every call in `window.__puterCalls` (so a test can check that exactly
 * two reference images, the model and the ratio were sent), returns a request
 * failure for the first quality tier the first time (to exercise the retry),
 * and answers with the sheet the test puts in `window.__puterSheet`.
 *
 * Never served by the app; only the test harness rewrites the SDK URL to it.
 */
(() => {
  const calls = [];
  let rejectedTier = false;
  const state = { sheet: null, fail: null, delay: 300 };
  window.__puterCalls = calls;
  window.__puterState = state;
  window.__puterSheet = async () => state.sheet;

  const txt2img = async (promptOrOptions, maybeOptions) => {
    const options = typeof promptOrOptions === "string"
      ? { prompt: promptOrOptions, ...(maybeOptions || {}) }
      : { ...promptOrOptions };
    calls.push({
      prompt: options.prompt,
      model: options.model,
      ratio: options.ratio,
      quality: options.quality,
      inputImages: (options.input_images || []).map((item) => ({
        name: item && item.name,
        type: item && item.type,
        size: item && item.size
      }))
    });
    await new Promise((resolve) => setTimeout(resolve, state.delay));
    if (state.fail) {
      const error = new Error(state.fail.message || "upstream_failed");
      error.errorCode = state.fail.code || "upstream_failed";
      throw error;
    }
    if (!rejectedTier && options.quality === "xhigh") {
      rejectedTier = true;
      const error = new Error("Unsupported quality tier: xhigh");
      error.code = "bad_request";
      throw error;
    }
    const source = await state.sheet;
    if (!source) throw new Error("mock has no sheet");
    const image = new Image();
    image.src = source;
    await image.decode().catch(() => {});
    return image;
  };

  window.puter = { ai: { txt2img } };
})();
