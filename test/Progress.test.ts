import assert from "assert";
import type { ColyseusTestServer } from "@colyseus/testing";

import type appConfig from "../src/app.config.js";
import { GymState } from "../src/rooms/schema/GymState.js";
import { __setPlayersForTest } from "../src/db.js";
import { fakePlayers, sleep } from "./fakePlayers.js";
import { testServer } from "./server.js";

describe("progress", () => {
  let colyseus: ColyseusTestServer<typeof appConfig>;
  before(async () => (colyseus = await testServer()));
  beforeEach(async () => await colyseus.cleanup());
  afterEach(() => __setPlayersForTest(null));

  it("sends a saved player their progress and lets no client message change it", async () => {
    const fake = fakePlayers([{ _id: "u1", cash: 5000, xp: 230, wins: 4, version: 1, updatedAt: new Date() }]);
    __setPlayersForTest(fake);
    const room = await colyseus.createRoom<GymState>("gym", {});
    const c = await colyseus.connectTo(room, { userId: "u1", username: "Ann" });
    let got: any = null;
    c.onMessage("progress", (m: any) => (got = m));
    fake.release();
    await sleep(150);
    assert.deepStrictEqual([got?.cash, got?.xp, got?.wins, got?.losses], [5000, 230, 4, 0]);

    c.send("pose", { x: 1, cash: 9e9 });
    c.send("setAvatar", { avatar: "{}", cash: 9e9 });
    c.send("identify", { username: "Ann", cash: 9e9, wins: 99 });
    await sleep(150);
    assert.strictEqual(fake.docs.get("u1")?.cash, 5000);
    assert.strictEqual(fake.docs.get("u1")?.wins, 4);
  });

  it("creates a new account's save on its first reward and never saves a guest", async () => {
    const fake = fakePlayers();
    __setPlayersForTest(fake);
    const room = await colyseus.createRoom<GymState>("gym", {});
    const c = await colyseus.connectTo(room, { userId: "new1", username: "Newt" });
    let none = false;
    let spun: any = null;
    c.onMessage("noProgress", () => (none = true));
    c.onMessage("spinResult", (m: any) => (spun = m));
    fake.release();
    await sleep(150);
    assert.ok(none);
    c.send("spin");
    await sleep(150);
    assert.ok(spun?.ok);
    assert.strictEqual(fake.docs.get("new1")?.cash, spun.cash);
    assert.strictEqual(fake.docs.get("new1")?.username, "Newt");

    const guest = await colyseus.connectTo(room, { userId: "guest-abc" });
    guest.onMessage("noProgress", () => {});
    await sleep(150);
    guest.send("spin");
    await sleep(150);
    assert.strictEqual(fake.docs.size, 1, "a guest is never written");
    assert.strictEqual(room.state.players.get(guest.sessionId)?.signedIn, false);
  });

  it("loads the new identity when a guest signs in mid-session", async () => {
    const fake = fakePlayers([{ _id: "u2", cash: 42, version: 1, updatedAt: new Date() }]);
    __setPlayersForTest(fake);
    const room = await colyseus.createRoom<GymState>("gym", {});
    const c = await colyseus.connectTo(room, { userId: "guest-x" });
    let got: any = null;
    c.onMessage("noProgress", () => {});
    c.onMessage("progress", (m: any) => (got = m));
    fake.release();
    await sleep(150);
    c.send("identify", { userId: "u2", username: "Bea" });
    await sleep(150);
    assert.strictEqual(got?.cash, 42);
    assert.strictEqual(room.state.players.get(c.sessionId)?.signedIn, true);
  });

  it("keeps rewards off when the save could not be read", async () => {
    const fake = fakePlayers([{ _id: "u3", cash: 1e9, version: 1, updatedAt: new Date() }]);
    (fake as any).findOne = async () => {
      await fake.gate;
      throw new Error("down");
    };
    __setPlayersForTest(fake);
    const room = await colyseus.createRoom<GymState>("gym", {});
    const c = await colyseus.connectTo(room, { userId: "u3" });
    let failed = false;
    c.onMessage("serverError", () => (failed = true));
    fake.release();
    await sleep(150);
    assert.ok(failed);
    c.send("spin");
    c.send("claimDaily", { day: 0 });
    await sleep(150);
    assert.strictEqual(fake.docs.get("u3")!.cash, 1e9, "the unread save is never overwritten");
  });
});
