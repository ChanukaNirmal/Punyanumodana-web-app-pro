/**
 * Serve helper for the test tools.
 *
 * bind-address bug guard: tools/serve.mjs compares the resolved file against
 * the root it was given, so the root must be absolute — a relative "." makes
 * every request answer 403. This module always passes an absolute path.
 */
import { spawn } from "node:child_process";
import { resolve } from "node:path";

export async function startServer(port = 8765, root = process.cwd()) {
  const child = spawn(process.execPath, [resolve("tools/serve.mjs"), resolve(root), String(port)], { stdio: "ignore" });
  await new Promise((done) => setTimeout(done, 500));
  return child;
}
