import assert from "assert";
import { createHash } from "crypto";
import { existsSync, readFileSync, readdirSync } from "fs";
import { SHARED_VERSION } from "../src/shared/version.js";

const read = (dir: string) => readdirSync(dir).filter((f) => f.endsWith(".js") && f !== "version.js").sort().map((f): [string, string] => [f, readFileSync(`${dir}/${f}`, "utf8").replace(/\r\n/g, "\n")]);
describe("shared rules", () => {
  it("match their version stamp (never edit src/shared here; run `npm run sync` in the frontend)", () => {
    const hash = createHash("sha256").update(read("src/shared").map(([n, s]) => `${n}\n${s}`).join("\n")).digest("hex").slice(0, 16);
    assert.strictEqual(hash, SHARED_VERSION);
  });
  it("are the same as the frontend's", function () {
    const there = "../Ragdoll-mma-club/src/shared";
    if (!existsSync(there)) return this.skip();
    assert.deepStrictEqual(read("src/shared"), read(there));
  });
});
