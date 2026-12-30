import assert from "assert";
import { __setPlayersForTest } from "../src/db.js";
import { __setVerifierForTest } from "../src/identity.js";
import { rankTarget, readMatching, skillOf } from "../src/rating.js";
import { careerLevel, seasonEnds } from "../src/shared/progress.js";
import { fakeLogin, fakePlayers, gym, join, testServer, until, type Player } from "./helpers.js";

describe("seasons, champions and prestige", () => {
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
  const fight = async (winner: Player, loser: Player, how: "queue" | "challenge" = "queue") => {
    const n = winner.got.reward.length + 1;
    const m = winner.got.matched.length + 1;
    if (how === "queue") for (const p of [winner, loser]) p.room.send("queue", { on: true });
    else {
      await winner.room.request("challenge", { to: loser.id });
      await loser.room.request("answer", { from: winner.id, yes: true });
    }
    await until(() => winner.got.matched.length === m && loser.got.matched.length === m);
    loser.room.send("quit");
    await until(() => winner.got.reward.length === n && loser.got.reward.length === n);
  };
  const save = (id: string, over = {}) => ({ _id: id, rev: 1, cup: 5, fights: 40, ...over, mm: { n: 30, rd: 60, r: 1500, ...(over as any).mm } });

  it("pulls everybody's skill a quarter back to the middle in a new season, and is less sure of it", () => {
    const end = seasonEnds(1);
    const mm = { ...readMatching(null), n: 50, r: 1700, rd: 50, at: end - 1000 };
    assert.deepStrictEqual(skillOf(mm, 0, end - 500).r, 1700);
    assert.deepStrictEqual([skillOf(mm, 0, end + 1000).r, skillOf(mm, 0, end + 1000).rd], [1600, 110]);
    assert.ok(rankTarget(900) === 0 && rankTarget(1500) > 600);
  });
  it("moves the visible rank with quick matches only, shows it to the room, and pays the underdog", async () => {
    const db = fakePlayers([save("a"), save("b", { mm: { r: 1690 } })]);
    const room = await gym(srv);
    const [a, b] = [await join(srv, room, { token: "account-a" }), await join(srv, room, { token: "account-b" })];
    await fight(a, b, "challenge");
    assert.deepStrictEqual([db.docs.get("a").rp, room.state.players.get(a.id)!.rank], [0, 0]);
    a.room.send("queue", { on: true });
    b.room.send("queue", { on: true });
    await until(() => room.seats.get(a.id)!.queuedAt && room.seats.get(b.id)!.queuedAt);
    for (const p of [a, b]) room.seats.get(p.id)!.queuedAt -= 60_000; // far apart, and they have just met
    await until(() => a.got.matched.length === 2);
    b.room.send("quit");
    await until(() => a.got.reward.length === 2 && b.got.reward.length === 2);
    const d = db.docs.get("a");
    assert.ok(d.rp > 20 && room.state.players.get(a.id)!.rank === d.rp + 1);
    const r = a.last("reward").res;
    assert.ok(r.lines.some((l: any) => l.label === "Underdog win") && r.rank.to === d.rp);
    assert.ok(!b.last("reward").res.lines.length);
  });
  it("crowns the best running streak, puts a bounty on it, and pays whoever ends it", async () => {
    const db = fakePlayers([save("a", { onlineStreak: 4 }), save("b"), save("c", { onlineStreak: 3 })]);
    const room = await gym(srv);
    const c = await join(srv, room, { token: "account-c" });
    assert.strictEqual(room.state.champion, c.id);
    const a = await join(srv, room, { token: "account-a" });
    const b = await join(srv, room, { token: "account-b" });
    assert.deepStrictEqual([room.state.champion, room.state.champStreak], [a.id, 4]);
    await fight(b, a, "challenge");
    assert.strictEqual(room.state.champion, a.id, "a friendly fight does not touch the streak");
    assert.ok(!b.last("reward").res.lines.some((l: any) => /bounty/.test(l.label)));
    for (const p of [a, b]) p.room.send("queue", { on: true });
    await until(() => room.seats.get(a.id)!.queuedAt && room.seats.get(b.id)!.queuedAt);
    for (const p of [a, b]) room.seats.get(p.id)!.queuedAt -= 60_000;
    await until(() => b.got.matched.length === 2);
    assert.deepStrictEqual(b.last("matched").champion, { corner: a.last("matched").corner, streak: 4, bounty: 200 });
    a.room.send("quit");
    await until(() => b.got.reward.length === 2 && a.got.reward.length === 2);
    assert.strictEqual(b.last("reward").res.lines.find((l: any) => /bounty/.test(l.label)).cash, 200);
    await until(() => room.state.champion === c.id);
    assert.deepStrictEqual([c.last("dethroned").by, c.last("dethroned").bounty], ["Name b", 200]);
    await c.room.leave();
    await until(() => room.state.champion === "");
    assert.strictEqual(db.docs.get("a").onlineStreak, 0);
  });
  it("sends better career fighters after prestige, and a worn title to the room", async () => {
    fakePlayers([save("p", { step: 20, knockouts: 60 })]);
    const room = await gym(srv);
    const a = await join(srv, room, { token: "account-p" });
    assert.strictEqual((await a.room.request("botStart", { step: 3 })).level, undefined);
    assert.ok((await a.room.request("act", { type: "prestige" })).ok);
    assert.strictEqual((await a.room.request("botStart", { step: 3 })).ok, false, "the ladder starts again");
    assert.strictEqual((await a.room.request("botStart", { step: 0 })).level, careerLevel(0, 1));
    assert.ok((await a.room.request("act", { type: "setTitle", id: "kos" })).ok);
    assert.strictEqual(room.state.players.get(a.id)!.title, "kos");
  });
});
