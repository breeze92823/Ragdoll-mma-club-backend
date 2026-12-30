import assert from "assert";
import type { ColyseusTestServer } from "@colyseus/testing";

import type appConfig from "../src/app.config.js";
import { GymState } from "../src/rooms/schema/GymState.js";
import { __setPlayersForTest, type PlayerDoc } from "../src/db.js";
import { SPIN_CAP, SPIN_EVERY_MS, SPIN_START, SPIN_WEDGES } from "../src/constants.js";
import { accrue, rollWedge, spinStateFrom } from "../src/spin.js";
import { testServer } from "./server.js";
import { fakePlayers, sleep } from "./fakePlayers.js";

describe("spin wheel", () => {
  let colyseus: ColyseusTestServer<typeof appConfig>;
  before(async () => (colyseus = await testServer()));
  beforeEach(async () => await colyseus.cleanup());
  afterEach(() => __setPlayersForTest(null));

  it("accrues one free spin per interval up to the cap", () => {
    const s = { spins: 0, nextAt: 1000 };
    accrue(s, 999);
    assert.strictEqual(s.spins, 0);
    accrue(s, 1000 + SPIN_EVERY_MS);
    assert.strictEqual(s.spins, 2);
    assert.strictEqual(s.nextAt, 1000 + 2 * SPIN_EVERY_MS);
    accrue(s, 1e15);
    assert.strictEqual(s.spins, SPIN_CAP);
    assert.strictEqual(s.nextAt, 1e15 + SPIN_EVERY_MS, "the clock waits while capped");
  });

  it("starts new players with SPIN_START spins and caps a bogus saved clock", () => {
    assert.strictEqual(spinStateFrom(null, 0).spins, SPIN_START);
    const s = spinStateFrom({ spins: 0, spinAt: 1e18 }, 5000);
    assert.strictEqual(s.nextAt, 5000 + SPIN_EVERY_MS);
  });

  it("rolls wedges by weight", () => {
    assert.strictEqual(rollWedge(0).id, SPIN_WEDGES[0].id);
    assert.strictEqual(rollWedge(0.9999999).id, "cash1500");
    assert.strictEqual(rollWedge(0.36).id, "cash100");
  });

  it("spends a spin, rolls the prize on the server and saves the count", async () => {
    const fake = fakePlayers([{ _id: "s1", cash: 5, wins: 3, spins: 2, spinAt: Date.now() + 60_000, version: 1, updatedAt: new Date() }]);
    __setPlayersForTest(fake);
    const room = await colyseus.createRoom<GymState>("gym", {});
    const c = await colyseus.connectTo(room, { userId: "s1" });
    const got: any[] = [];
    let state: any = null;
    c.onMessage("progress", () => {});
    c.onMessage("spins", (m: any) => (state = m));
    c.onMessage("spinResult", (m: any) => got.push(m));
    c.onMessage("daily", () => {});
    fake.release();
    await sleep(150);
    assert.strictEqual(state?.spins, 2);

    c.send("spin");
    c.send("spin");
    c.send("spin");
    await sleep(200);
    assert.strictEqual(got.length, 3);
    // Paid spins answer after their write, so the refusal may come first.
    const paid = got.filter((r) => r.ok);
    assert.strictEqual(paid.length, 2);
    for (const r of paid) assert.strictEqual(r.cash, SPIN_WEDGES.find((w) => w.id === r.id)?.cash);
    assert.deepStrictEqual(got.filter((r) => !r.ok).map((r) => r.reason), ["none"]);
    const total = 5 + paid[0].cash + paid[1].cash;
    assert.strictEqual(paid[1].totalCash, total);
    assert.strictEqual(fake.docs.get("s1")?.cash, total, "the server pays the prize");
    assert.strictEqual(fake.docs.get("s1")?.spins, 0);
    assert.strictEqual(fake.docs.get("s1")?.wins, 3, "the rest of the save is untouched");
  });

  it("gives the spin back and pays nothing when the save fails", async () => {
    const fake = fakePlayers([{ _id: "s2", cash: 5, spins: 1, spinAt: Date.now() + 60_000, version: 1, updatedAt: new Date() }]);
    __setPlayersForTest(fake);
    const room = await colyseus.createRoom<GymState>("gym", {});
    const c = await colyseus.connectTo(room, { userId: "s2" });
    const got: any[] = [];
    c.onMessage("progress", () => {});
    c.onMessage("spins", () => {});
    c.onMessage("daily", () => {});
    c.onMessage("spinResult", (m: any) => got.push(m));
    fake.release();
    await sleep(150);
    const updateOne = fake.updateOne;
    (fake as any).updateOne = async () => {
      throw new Error("down");
    };
    c.send("spin");
    await sleep(100);
    assert.deepStrictEqual([got[0]?.ok, got[0]?.reason, got[0]?.spins], [false, "save", 1]);
    (fake as any).updateOne = updateOne;
    c.send("spin");
    await sleep(100);
    assert.ok(got[1]?.ok);
    assert.strictEqual(got[1].totalCash, 5 + got[1].cash);
  });

  it("lets a guest spin without saving anything", async () => {
    const fake = fakePlayers();
    __setPlayersForTest(fake);
    const room = await colyseus.createRoom<GymState>("gym", {});
    const c = await colyseus.connectTo(room, { userId: "guest-q" });
    let res: any = null;
    c.onMessage("noProgress", () => {});
    c.onMessage("spins", () => {});
    c.onMessage("spinResult", (m: any) => (res = m));
    c.onMessage("daily", () => {});
    fake.release();
    await sleep(150);
    c.send("spin");
    await sleep(150);
    assert.ok(res?.ok);
    assert.strictEqual(res.spins, SPIN_START - 1);
    assert.strictEqual(fake.docs.size, 0);
  });
});
