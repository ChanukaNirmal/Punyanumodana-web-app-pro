/**
 * Compare BASE_PROMPT with the user's prompt, line by line.
 *   node tools/check-prompt.mjs <user-prompt.txt>
 */
import { readFileSync } from "node:fs";
import { BASE_PROMPT } from "../js/imagegen.js";

const text = readFileSync(process.argv[2], "utf8").replace(/\r\n/g, "\n");
const expected = text.split("\n");
// Trailing blank lines in the pasted text are not part of the brief.
while (expected.length && !expected[expected.length - 1].trim()) expected.pop();
const actual = BASE_PROMPT.split("\n");

let diff = 0;
const max = Math.max(expected.length, actual.length);
for (let i = 0; i < max; i += 1) {
  const a = expected[i] === undefined ? "<missing>" : JSON.stringify(expected[i]);
  const b = actual[i] === undefined ? "<missing>" : JSON.stringify(actual[i]);
  if (a !== b) {
    diff += 1;
    console.log("line " + (i + 1) + "\n  user: " + a + "\n  app : " + b);
  }
}
console.log(diff === 0
  ? "MATCH: " + actual.length + " lines identical"
  : "DIFFERENCES: " + diff + " of " + max + " lines");
