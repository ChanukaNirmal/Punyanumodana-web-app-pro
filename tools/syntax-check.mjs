import { copyFileSync, mkdtempSync, rmSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join } from "node:path";

const root = "D:\\punnyanumodana pro";
const all = (await import("node:fs")).readdirSync(join(root, "js"))
  .filter((name) => name.endsWith(".js"))
  .map((name) => "js/" + name)
  .sort();
const files = [...all, "sw.js"];
const dir = mkdtempSync(join(tmpdir(), "pnm-check-"));
let failed = false;
for (const file of files) {
  const temp = join(dir, file.replace(/[\\/]/g, "_") + ".mjs");
  copyFileSync(join(root, file), temp);
  try {
    execFileSync(process.execPath, ["--check", temp], { stdio: "pipe" });
    console.log("OK   ", file);
  } catch (error) {
    failed = true;
    console.log("FAIL ", file);
    console.log(String(error.stderr || error.message));
  }
}
rmSync(dir, { recursive: true, force: true });
process.exit(failed ? 1 : 0);
