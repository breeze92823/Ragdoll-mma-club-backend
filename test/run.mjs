// Runs every test file at the same time, each in its own process and on its own port.
import { spawn } from "node:child_process";
import { readdirSync } from "node:fs";

const only = process.argv.slice(2);
const files = readdirSync("test").filter((f) => f.endsWith(".test.ts") && (!only.length || only.some((o) => f.startsWith(o))));
const results = await Promise.all(files.map((f, i) => new Promise((done) => {
  const child = spawn(process.execPath, ["node_modules/mocha/bin/mocha.js", "-r", "tsx", `test/${f}`, "--exit", "--timeout", "15000"], { env: { ...process.env, TEST_PORT: String(2600 + i) } });
  let out = "";
  for (const s of [child.stdout, child.stderr]) s.on("data", (d) => (out += d));
  child.on("close", (code) => done({ f, code, out }));
})));
for (const r of results) console.log(r.out.split("\n").filter((l) => /[✔✓]|\d+\) |passing|failing|Error|tick rate|^\s+at .*(src|test)|expected|actual|^\s*[+-]/.test(l)).join("\n"));
process.exit(results.some((r) => r.code) ? 1 : 0);
