/**
 * Stand-in for the Puter.js CDN (https://js.puter.com/v2/) for local tests.
 *
 * It exposes the same `window.puter` shape the real SDK does:
 *   puter.env, puter.auth.getUser() / isSignedIn() / signIn(), puter.ai.txt2img()
 *
 * `window.__puterCalls` records every image request (so a test can check that
 * exactly two reference images, the model and the ratio were sent);
 * `window.__puterState` steers the mock:
 *   signedIn (false), fail ({ message, code } | null), delay (ms), sheet (src)
 * The first `xhigh` request is refused once (to exercise the quality retry).
 * `puter.auth.signIn()` records the attempt and signs the mock user in, the way
 * the browser tab would after the real Puter window.
 *
 * Never served by the app; only the test harness rewrites the SDK URL to it.
 */
(() => {
  const calls = [];
  let rejectedTier = false;
  const state = {
    sheet: null,
    fail: null,
    delay: 300,
    signedIn: false,
    signInError: null,
    signInAttempts: 0,
    windowOpens: 0
  };
  window.__puterCalls = calls;
  window.__puterState = state;
  window.__puterSheet = async () => state.sheet;

  const txt2img = async (promptOrOptions, maybeOptions) => {
    const options = typeof promptOrOptions === "string"
      ? { prompt: promptOrOptions, ...(maybeOptions || {}) }
      : { ...promptOrOptions };
    calls.push({
      signedIn: state.signedIn,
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
    if (!state.signedIn) {
      const error = new Error("Unauthorized");
      error.code = "401";
      throw error;
    }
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

  const auth = {
    async getUser() {
      if (!state.signedIn) throw new Error("Unauthorized");
      return { username: "test-donor" };
    },
    async isSignedIn() {
      return state.signedIn;
    },
    async signIn() {
      state.signInAttempts += 1;
      await new Promise((resolve) => setTimeout(resolve, 200));
      if (state.signInError) throw new Error(state.signInError);
      state.signedIn = true;
      return { username: "test-donor" };
    },
    async signOut() {
      state.signedIn = false;
    }
  };

  window.puter = { env: "web", auth, ai: { txt2img } };
})();
