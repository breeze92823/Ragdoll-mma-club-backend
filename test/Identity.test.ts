import assert from "assert";
import { __setPlayersForTest } from "../src/db.js";
import { __setVerifierForTest, verifyToken } from "../src/identity.js";
import { __resetLeaderboardForTest } from "../src/leaderboard.js";
import { fakeLogin, fakePlayers, gym, join, sleep, testServer, until } from "./helpers.js";

describe("identity and saves", () => {
  let srv: Awaited<ReturnType<typeof testServer>>;
  before(async () => (srv = await testServer()));
  beforeEach(async () => {
    await srv.cleanup();
    fakeLogin();
  });
  afterEach(() => {
    __setPlayersForTest(null);
    __setVerifierForTest(null);
  });

  it("uses only the account Bloxity names: a claimed userId opens nothing", async () => {
    fakePlayers([{ _id: "rich", cash: 9999, rev: 3 }]);
    const room = await gym(srv);
    const thief = await join(srv, room, { userId: "rich", username: "rich", token: "forged-token" });
    assert.strictEqual(room.seats.get(thief.id)!.profile.cash, 300);
    assert.strictEqual(room.state.players.get(thief.id)!.userId, "");
    const owner = await join(srv, room, { token: "account-rich", username: "ignored" });
    assert.strictEqual(room.seats.get(owner.id)!.profile.cash, 9999);
    assert.strictEqual(room.state.players.get(owner.id)!.username, "Name rich");
  });
  it("refuses tokens that are not tokens without asking anybody", async () => {
    __setVerifierForTest(async () => assert.fail("asked"));
    for (const t of [undefined, null, 5, "", "short", "x".repeat(5000), {}]) assert.strictEqual(await verifyToken(t), null);
  });
  it("saves an account's purchases, never a guest's, and never spends twice", async () => {
    const db = fakePlayers([{ _id: "u1", cash: 500, rev: 1 }]);
    const room = await gym(srv);
    const a = await join(srv, room, { token: "account-u1" });
    const both = await Promise.all([a.room.request("act", { type: "buy", id: "gl-lime" }), a.room.request("act", { type: "buy", id: "gl-sky" })]);
    assert.deepStrictEqual(both.map((r: any) => r.ok), [true, false]);
    assert.strictEqual(db.docs.get("u1").cash, 50);
    assert.ok(db.docs.get("u1").owned.includes("gl-lime"));
    const g = await join(srv, room, {});
    assert.ok((await g.room.request("act", { type: "claimDaily", day: 0 })).ok);
    assert.strictEqual(db.docs.size, 1);
  });
  it("remembers with the account that the list of keys is hidden", async () => {
    const db = fakePlayers([{ _id: "u1", cash: 500, rev: 1 }]);
    const room = await gym(srv);
    const a = await join(srv, room, { token: "account-u1" });
    assert.strictEqual(room.seats.get(a.id)!.profile.hideKeys, false);
    assert.ok((await a.room.request("act", { type: "hideKeys", on: true })).ok);
    assert.strictEqual(db.docs.get("u1").hideKeys, true);
    await a.room.leave();
    const later = await gym(srv); // the empty room has closed
    const again = await join(srv, later, { token: "account-u1" });
    assert.strictEqual(later.seats.get(again.id)!.profile.hideKeys, true);
  });
  it("takes the newer copy when another server saved the account meanwhile", async () => {
    const db = fakePlayers([{ _id: "u1", cash: 500, rev: 1 }]);
    const room = await gym(srv);
    const a = await join(srv, room, { token: "account-u1" });
    Object.assign(db.docs.get("u1"), { cash: 20, rev: 2 });
    const r = await a.room.request("act", { type: "buy", id: "gl-lime" });
    assert.deepStrictEqual([r.ok, r.reason], [false, "save"]);
    assert.strictEqual(db.docs.get("u1").cash, 20);
    assert.strictEqual(room.seats.get(a.id)!.profile.cash, 20);
  });
  it("pays and writes nothing while a save cannot be read", async () => {
    const db = fakePlayers([{ _id: "u1", cash: 500, rev: 1 }]);
    db.down = true;
    const room = await gym(srv);
    const a = await join(srv, room, { token: "account-u1", noWait: true });
    await sleep(80);
    assert.strictEqual(room.seats.get(a.id)!.loaded, false);
    db.down = false;
    assert.strictEqual((await a.room.request("act", { type: "claimDaily", day: 0 })).reason, "loading");
    assert.strictEqual(db.docs.get("u1").cash, 500);
  });
  it("carries a guest's session into a new account at sign-in, but never over an old one", async () => {
    const db = fakePlayers([{ _id: "old", cash: 7000, rev: 1 }]);
    const room = await gym(srv);
    for (const [who, cash] of [["new", 777], ["old", 7000]] as const) {
      const g = await join(srv, room, {});
      const seat = room.seats.get(g.id)!;
      seat.profile.cash = 777;
      seat.profile.fights = 2;
      g.room.send("identify", { token: `account-${who}` });
      await until(() => seat.account?.userId === who && seat.loaded);
      assert.strictEqual(seat.profile.cash, cash);
    }
    assert.strictEqual(db.docs.get("old").cash, 7000);
  });
  it("moves a platform guest's save to the first account that signs in, and to no other", async () => {
    fakePlayers([{ _id: "g1", cash: 1234, fights: 3, rev: 2 }]);
    const room = await gym(srv);
    const a = await join(srv, room, { token: "account-first+g1" });
    const b = await join(srv, room, { token: "account-second+g1" });
    assert.deepStrictEqual([a, b].map((p) => room.seats.get(p.id)!.profile.cash), [1234, 300]);
  });
  it("keeps one live session per account", async () => {
    fakePlayers();
    const room = await gym(srv);
    const a = await join(srv, room, { token: "account-same" });
    const b = await join(srv, room, { token: "account-same" });
    await until(() => !room.seats.has(a.id));
    assert.ok(room.seats.has(b.id));
  });
  it("lists the top players and holds 50, not 51", async () => {
    fakePlayers([{ _id: "a", username: "Ann", wins: 9 }, { _id: "b", username: "Bo", wins: 4 }]);
    __resetLeaderboardForTest();
    const room = await gym(srv);
    const a = await join(srv, room, { token: "account-b" });
    await (room as any).sendBoards(room.seats.get(a.id));
    await until(() => a.last("leaderboard"));
    assert.deepStrictEqual(a.last("leaderboard").boards.wins, [{ name: "Ann", value: 9 }, { name: "Bo", value: 4 }]);
    assert.strictEqual(a.last("leaderboard").ranks.wins, 2);
    await Promise.all(Array.from({ length: 49 }, () => join(srv, room, {})));
    assert.strictEqual(room.seats.size, 50);
    await assert.rejects(srv.connectTo(room as any, {}));
  });
  it("bounds the lobby pose and cleans names", async () => {
    const room = await gym(srv);
    const a = await join(srv, room, { username: "<b>Bad\u0007 Name</b>".repeat(5), pfp: "javascript:alert(1)" });
    a.room.send("pose", { x: 1e9, y: "high", z: -1e12, yaw: 7, speed: -3 });
    a.room.send("setAvatar", { avatar: "x".repeat(4000) });
    await sleep(80);
    const p = room.state.players.get(a.id)!;
    assert.deepStrictEqual([p.x, p.y, p.z, p.speed, p.avatar, p.pfp], [200, 0, -200, 0, "", ""]);
    assert.ok(p.username.length <= 32 && !/[<>\u0007]/.test(p.username));
  });
});
