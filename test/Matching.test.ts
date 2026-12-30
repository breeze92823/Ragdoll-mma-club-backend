import assert from "assert";
import { __setMatchesForTest, __setPlayersForTest } from "../src/db.js";
import { __setVerifierForTest } from "../src/identity.js";
import { NAMES, cupFoe } from "../src/cup.js";
import { choosePairs, costOf, gapAllowed, type Seeker } from "../src/matching.js";
import { glicko, metToday, payShare, readMatching, record, rivalOf, skillOf, type Matching } from "../src/rating.js";
import { createBot, think } from "../src/shared/bot.js";
import { botFor } from "../src/shared/replay.js";
import { createFight, packInput, pushLog, step } from "../src/shared/sim.js";
import { fakeLogin, fakePlayers, gym, join, testServer, until, type Player } from "./helpers.js";

const NOW = 1_800_000_000_000;
const mm = (over: Partial<Matching> = {}) => ({ ...readMatching(null), n: 50, rd: 60, ...over });
const seeker = (who: string, r: number, waited = 0, over: Partial<Matching> = {}): Seeker => ({ who, r, waited, mm: mm({ r, ...over }) });
const names = (ps: { a: Seeker; b: Seeker }[]) => ps.map((p) => [p.a.who, p.b.who].sort().join("")).sort();
const outcome = (over = {}) => ({ who: "x", foe: { r: 1300, rd: 60 }, score: 1, quit: false, close: false, rated: true, careerStep: 0, now: NOW, ...over });

describe("skill rating", () => {
  it("gives the numbers of Glickman's worked example", () => {
    // One game of it: 1500 (200) beats 1400 (30).
    const g = glicko({ r: 1500, rd: 200, vol: 0.06 }, { r: 1400, rd: 30 }, 1);
    assert.ok(Math.abs(g.r - 1563.6) < 0.5 && Math.abs(g.rd - 175.4) < 0.5, JSON.stringify(g));
  });
  it("moves new players faster than settled ones, and grows unsure while somebody is away", () => {
    const up = (rd: number) => glicko({ r: 1300, rd, vol: 0.06 }, { r: 1300, rd: 60 }, 1).r - 1300;
    assert.ok(up(220) > 3 * up(60));
    const m = mm({ at: NOW - 30 * 86_400_000 });
    assert.ok(skillOf(m, 0, NOW).rd > 100 && skillOf(m, 0, NOW).rd <= 220);
  });
  it("reads broken saves as something sane", () => {
    const m = readMatching({ r: NaN, rd: "x", run: Infinity, recent: [1, ["a"]], rivals: [null, {}], met: 3, spar: 9 });
    assert.deepStrictEqual([m.r, m.rd, m.run, m.recent, m.rivals, m.spar], [1300, 220, 0, [], [], 0.4]);
  });
  it("never rewards giving up with an easier search", () => {
    const m = mm();
    record(m, outcome({ score: 0 }));
    record(m, outcome({ score: 0 }));
    assert.strictEqual(m.run, -2);
    const before = m.r;
    record(m, outcome({ score: 0, quit: true }));
    assert.deepStrictEqual([m.run as number, m.r < before], [0, true]);
  });
  it("counts fights per person and day, and leaves the skill alone when a fight is not rated", () => {
    const m = mm({ r: 1500 });
    for (let i = 0; i < 4; i++) record(m, outcome({ rated: false }));
    assert.deepStrictEqual([metToday(m, "x", NOW), metToday(m, "x", NOW + 86_400_000), m.r, m.n], [4, 0, 1500, 50]);
    assert.deepStrictEqual([0, 2, 3, 4, 5, 20].map(payShare), [1, 1, 0.5, 0.5, 0.25, 0.25]);
  });
  it("makes rivals of two people after two close fights, and tells it once", () => {
    const m = mm();
    assert.strictEqual(record(m, outcome({ close: true })), false);
    assert.strictEqual(record(m, outcome({ score: 0 })), false);
    assert.strictEqual(rivalOf(m, "x"), null);
    assert.strictEqual(record(m, outcome({ close: true })), true);
    assert.strictEqual(record(m, outcome({ close: true })), false);
    assert.deepStrictEqual([rivalOf(m, "x")!.wins, rivalOf(m, "x")!.losses], [3, 1]);
  });
});

describe("matchmaking", () => {
  it("widens the search with time", () => {
    assert.deepStrictEqual([0, 3000, 8000, 10_000].map(gapAllowed), [100, 100, 300, 400]);
  });
  it("pairs the closest players, not the oldest searches", () => {
    assert.deepStrictEqual(names(choosePairs([seeker("a", 1300, 2000), seeker("b", 1390, 1500), seeker("c", 1310), seeker("d", 1400)], [], NOW)), ["ac", "bd"]);
    assert.deepStrictEqual(choosePairs([seeker("a", 1300), seeker("b", 1500)], [], NOW), []);
    assert.strictEqual(choosePairs([seeker("a", 1300, 7000), seeker("b", 1500, 7000)], [], NOW).length, 1);
  });
  it("never puts a newcomer against somebody more than 300 away, however long they wait", () => {
    assert.strictEqual(choosePairs([seeker("a", 1300, 90_000, { n: 3 }), seeker("b", 1650, 90_000)], [], NOW).length, 0);
    assert.strictEqual(choosePairs([seeker("a", 1300, 90_000), seeker("b", 1650, 90_000)], [], NOW).length, 1);
  });
  it("prefers a slightly weaker opponent on a winning run for somebody on a losing one", () => {
    const loser = seeker("l", 1500, 0, { run: -3 });
    assert.deepStrictEqual(names(choosePairs([loser, seeker("e", 1530), seeker("w", 1430, 0, { run: 3 })], [], NOW)), ["lw"]);
  });
  it("avoids the last opponent, brings rivals back later, and does not give two hard fights in a row", () => {
    const a = seeker("a", 1500, 0, { recent: [["b", NOW - 60_000]] });
    assert.strictEqual(choosePairs([a, seeker("b", 1500)], [], NOW).length, 0);
    assert.strictEqual(choosePairs([{ ...a, waited: 9000 }, seeker("b", 1500, 9000)], [], NOW).length, 1);
    const r = seeker("a", 1500, 0, { rivals: [{ id: "b", close: 2, wins: 1, losses: 1, last: 0 }] });
    assert.deepStrictEqual(names(choosePairs([r, seeker("b", 1540), seeker("c", 1500)], [], NOW)), ["ab"]);
    assert.ok(costOf(seeker("a", 1400, 0, { hard: true }), seeker("b", 1500), NOW) > costOf(seeker("a", 1400), seeker("b", 1500), NOW));
  });
  it("waits a moment when somebody much better is about to be free, but never past 10 seconds", () => {
    const two = (w: number) => [seeker("a", 1300, w), seeker("b", 1520, w)];
    const soon = [{ ...seeker("c", 1310), eta: 1500 }];
    const held = new Set<string>();
    assert.strictEqual(choosePairs(two(7000), [], NOW).length, 1);
    assert.strictEqual(choosePairs(two(7000), soon, NOW, held).length, 0);
    assert.deepStrictEqual([...held].sort(), ["a", "b"]);
    assert.strictEqual(choosePairs(two(9000), soon, NOW).length, 1, "too late to be worth it");
    assert.strictEqual(choosePairs(two(7000), [{ ...seeker("c", 1700), eta: 500 }], NOW).length, 1, "not better");
  });
  it("makes far more even fights than first come, first served", () => {
    let seed = 7;
    const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    let ours = 0;
    let n = 0;
    let fifo = 0;
    for (let round = 0; round < 300; round++) {
      const ps = Array.from({ length: 8 }, (_, i) => seeker(`p${i}`, 1100 + rand() * 900, 5000 + rand() * 5000));
      for (const p of choosePairs(ps, [], NOW)) (ours += p.gap), n++;
      for (let i = 0; i < 8; i += 2) fifo += Math.abs(ps[i].r - ps[i + 1].r) / 4;
    }
    console.log(`      average gap ${Math.round(ours / n)} instead of ${Math.round(fifo / 300)}, ${((n / 1200) * 100).toFixed(0)}% paired at once`);
    assert.ok(ours / n < fifo / 300 / 2);
  });
});

describe("matchmaking in the gym", () => {
  let srv: Awaited<ReturnType<typeof testServer>>;
  let logs: any[];
  before(async () => (srv = await testServer()));
  beforeEach(async () => {
    await srv.cleanup();
    fakeLogin();
    logs = [];
    __setMatchesForTest({
      insertOne: async (d: any) => ({ insertedId: logs.push(structuredClone(d)) }),
      updateOne: async (f: any, u: any) => Object.assign(logs[f._id - 1], u.$set),
    } as any);
  });
  afterEach(() => {
    __setPlayersForTest(null);
    __setMatchesForTest(null);
    __setVerifierForTest(null);
  });
  const search = (...ps: Player[]) => ps.forEach((p) => p.room.send("queue", { on: true }));
  const rewards = (n: number, ...ps: Player[]) => until(() => ps.every((p) => p.got.reward.length === n));

  it("rates quick matches, logs them, and never shows the rating to anybody", async () => {
    const db = fakePlayers();
    const room = await gym(srv);
    const [a, b] = [await join(srv, room, { token: "account-a" }), await join(srv, room, { token: "account-b" })];
    search(a, b);
    await until(() => a.got.matched.length && b.got.matched.length);
    b.room.send("quit");
    await rewards(1, a, b);
    const [x, y] = [db.docs.get("a").mm, db.docs.get("b").mm];
    assert.ok(x.r > 1300 && y.r < 1300 && x.n === 1 && y.run === 0);
    assert.ok(Math.abs(x.r + y.r - 2600) < 0.01, "both were judged by their skill before the fight");
    assert.strictEqual(db.docs.get("a").onlineWins, 1);
    assert.ok(!JSON.stringify([a.got, b.got]).includes('"mm"'));
    assert.deepStrictEqual([logs[0].kind, logs[0].rated, logs[0].method, logs[0].players[0].id], ["quick", true, "FORFEIT", "a"]);
    search(a);
    await until(() => logs[0].after0 === "again");
    await b.room.leave();
    await until(() => logs[0].after1 === "left");
  });
  it("keeps challenges and their rematches off skill and online records, and pays less after three", async () => {
    const db = fakePlayers();
    const room = await gym(srv);
    const [a, b] = [await join(srv, room, { token: "account-a" }), await join(srv, room, { token: "account-b" })];
    for (let i = 1; i <= 4; i++) {
      assert.ok((await a.room.request("challenge", { to: b.id })).ok);
      assert.ok((await b.room.request("answer", { from: a.id, yes: true })).ok);
      await until(() => a.got.matched.length === i && b.got.matched.length === i);
      b.room.send("quit");
      await rewards(i, a, b);
    }
    const d = db.docs.get("a");
    assert.deepStrictEqual([d.wins, d.onlineWins, d.onlineStreak, d.mm.n, d.mm.r], [4, 0, 0, 0, 1300]);
    assert.deepStrictEqual(a.got.reward.map((r: any) => r.res.lines[0].cash), [240, 240, 240, 120]);
    assert.ok(logs.length === 4 && logs.every((l) => l.kind === "challenge" && !l.rated));
  });
  it("sends a cup opponent to a searching rookie after 3 seconds, harder after a win and easier after a loss", async () => {
    const db = fakePlayers();
    const room = await gym(srv);
    const a = await join(srv, room, { token: "account-r" });
    const seat = room.seats.get(a.id)!;
    const fight = async (winner: number) => {
      search(a);
      await until(() => seat.queuedAt);
      seat.queuedAt -= 3000;
      const n = a.got.cup.length;
      await until(() => a.got.cup.length > n);
      const setup = await a.room.request("botStart", { cup: true });
      const s: any = createFight({ seed: setup.seed, modsA: setup.mods } as any);
      const bot = createBot(botFor(setup.step, setup.seed, setup.level) as any);
      const me = createBot({ style: "pressure", level: 1, seed: 4 });
      const log: number[] = [];
      while (s.phase !== "over") {
        const input = winner === 0 ? think(me, s, 0) : packInput(0, 0);
        pushLog(log, input);
        step(s, input, think(bot, s, 1));
      }
      seat.bot!.startedAt -= 600_000;
      const r = await a.room.request("botEnd", { log });
      assert.strictEqual(s.result.winner, winner);
      return { setup, r };
    };
    const one = await fight(0);
    assert.ok(one.setup.fight === 1 && one.setup.level === -0.6 && one.setup.foe.name && one.setup.foe.look >= 0);
    assert.deepStrictEqual([one.r.res.cup.fight, one.r.res.cup.got.cash], [1, 150]);
    const two = await fight(1);
    assert.strictEqual(two.setup.level, -0.45);
    assert.notStrictEqual(two.setup.foe.name, one.setup.foe.name);
    const three = await fight(0);
    assert.strictEqual(three.setup.level, -0.65);
    const d = db.docs.get("r");
    assert.deepStrictEqual([d.cup, d.onlineWins, d.mm.n, d.owned.includes("gl-rookie")], [3, 0, 0, true], "never an online win or rating");
    await a.room.leave();
    await until(() => logs.some((l) => l.kind === "leave"));
    const l = logs.find((x) => x.kind === "leave");
    assert.deepStrictEqual([l.id, l.fights, l.cup, l.doing, l.lastWon], ["r", 3, 3, "menu", true]);
  });
  it("sends no cup opponent to somebody who skipped the cup, but the usual sparring offer", async () => {
    const room = await gym(srv);
    const a = await join(srv, room, {});
    assert.ok((await a.room.request("act", { type: "skipCup", off: true })).ok);
    assert.strictEqual((await a.room.request("botStart", { cup: true })).ok, false);
    search(a);
    await until(() => room.seats.get(a.id)!.queuedAt);
    room.seats.get(a.id)!.queuedAt -= 9000;
    await until(() => a.got.offerBot.length);
    assert.strictEqual(a.got.cup.length, 0);
  });
  it("prefers a real player to a cup opponent, and counts that fight for the cup", async () => {
    const db = fakePlayers();
    const room = await gym(srv);
    const [a, b] = [await join(srv, room, { token: "account-a" }), await join(srv, room, { token: "account-b" })];
    search(a, b);
    await until(() => a.got.matched.length && b.got.matched.length);
    assert.deepStrictEqual(a.last("matched").cup, { fight: 1, of: 5 });
    assert.strictEqual((await a.room.request("botStart", { cup: true })).ok, false);
    b.room.send("quit");
    await rewards(1, a, b);
    assert.deepStrictEqual([db.docs.get("a").cup, db.docs.get("b").cup], [1, 0], "quitting does not count");
  });
  it("gives cup opponents no name of anybody in the room", () => {
    const rest = NAMES.slice(1);
    assert.strictEqual(cupFoe([...rest.map((n) => n.toUpperCase())]).name, NAMES[0]);
    assert.ok(cupFoe(NAMES).name);
  });
  it("introduces rivals", async () => {
    const r = (id: string) => ({ n: 20, rd: 60, r: 1500, rivals: [{ id, close: 2, wins: 2, losses: 1, last: 1 }] });
    fakePlayers([{ _id: "a", rev: 1, mm: r("b") }, { _id: "b", rev: 1, mm: r("a") }]);
    const room = await gym(srv);
    const [a, b] = [await join(srv, room, { token: "account-a" }), await join(srv, room, { token: "account-b" })];
    search(a, b);
    await until(() => a.got.matched.length && b.got.matched.length);
    assert.deepStrictEqual(a.last("matched").rival, { wins: 2, losses: 1 });
  });
  it("books a loss when somebody opens a second window to escape a fight", async () => {
    const db = fakePlayers();
    const room = await gym(srv);
    const [a, b] = [await join(srv, room, { token: "account-a" }), await join(srv, room, { token: "account-b" })];
    search(a, b);
    await until(() => a.got.matched.length && b.got.matched.length);
    const again = await join(srv, room, { token: "account-b" });
    assert.strictEqual(db.docs.get("b").losses, 1);
    assert.strictEqual(room.seats.get(again.id)!.profile.losses, 1);
  });
  it("offers a sparring bot at the player's level, checks it by replay, and keeps their place in the queue", async () => {
    const db = fakePlayers([{ _id: "p", rev: 1, step: 0, mm: { n: 30, rd: 60, r: 1800 } }]);
    const room = await gym(srv);
    const a = await join(srv, room, { token: "account-p" });
    const seat = room.seats.get(a.id)!;
    search(a);
    await until(() => seat.queuedAt);
    seat.queuedAt -= 6000;
    const setup = await a.room.request("botStart", { spar: true });
    assert.ok(setup.ok && setup.level === 0.55 && setup.step > 0, JSON.stringify(setup));
    const s: any = createFight({ seed: setup.seed, modsA: setup.mods } as any);
    const bot = createBot(botFor(setup.step, setup.seed, setup.level) as any);
    const me = createBot({ style: "pressure", level: 1, seed: 4 });
    const log: number[] = [];
    while (s.phase !== "over") {
      const input = think(me, s, 0);
      pushLog(log, input);
      step(s, input, think(bot, s, 1));
    }
    seat.bot!.startedAt -= 600_000;
    const r = await a.room.request("botEnd", { log });
    assert.ok(r.ok && r.res.won === (s.result.winner === 0));
    const waited = Date.now() - seat.queuedAt;
    assert.ok(waited >= 6000 && waited < 7000, `waited ${waited}`);
    const d = db.docs.get("p");
    assert.deepStrictEqual([d.step, d.onlineWins, d.mm.r, d.mm.spar], [0, 0, 1800, s.result.winner === 0 ? 0.04 : s.result.winner === 1 ? -0.06 : 0]);
    assert.strictEqual(logs[0].kind, "spar");
  });
  it("matches somebody who walked out of a bot fight without a word and searches again", async () => {
    const room = await gym(srv);
    const [a, b] = [await join(srv, room, {}), await join(srv, room, {})];
    assert.ok((await a.room.request("botStart", { spar: true })).ok);
    search(a, b);
    await until(() => a.got.matched.length && b.got.matched.length);
  });
});
