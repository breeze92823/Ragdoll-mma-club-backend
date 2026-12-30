import assert from "assert";

import { CASH_MAX } from "../src/constants.js";
import { readProgress } from "../src/progress.js";

const ZERO = { cash: 0, xp: 0, wins: 0, losses: 0, knockouts: 0, bestStreak: 0 };

describe("readProgress", () => {
  it("starts a new player at zero", () => {
    assert.deepStrictEqual(readProgress(null), ZERO);
    assert.deepStrictEqual(readProgress({}), ZERO);
  });

  it("bounds a damaged document and drops unknown fields", () => {
    const doc = { cash: 1e40, xp: -5, wins: 3.7, losses: NaN, knockouts: "9", bestStreak: 2, hack: 1 };
    assert.deepStrictEqual(readProgress(doc as any), { ...ZERO, cash: CASH_MAX, wins: 3, bestStreak: 2 });
  });
});
