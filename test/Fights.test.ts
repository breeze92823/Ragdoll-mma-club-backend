import assert from "assert";
import { __setPlayersForTest } from "../src/db.js";
import { __setVerifierForTest } from "../src/identity.js";
import { LiveFight } from "../src/liveFight.js";
import { packInput, pushLog, step, createFight } from "../src/shared/sim.js";
import { createBot, think } from "../src/shared/bot.js";
import { botFor } from "../src/shared/replay.js";
import { modsFor } from "../src/economy.js";
import { fakeLogin, fakePlayers, gym, join, sleep, testServer, until, type Player } from "./helpers.js";

const NEUTRAL = modsFor({}, true);
const I = (press = 0, block = 0, mx = 0, mz = 0) => packInput(mx, mz, block, press);

describe("live fight", () => {
  const started = () => {
    const f = new LiveFight("t", ["a", "b"], [NEUTRAL, NEUTRAL], 0, 5);
    f.ready = [true, true];
    return f;
  };
  const toBell = (f: LiveFight) => {
    let n = 0;
    while (f.state.phase !== "fight") f.update(34, ++n);
  };

  it("waits for both players, but not for ever", () => {
    const f = new LiveFight("t", ["a", "b"], [NEUTRAL, NEUTRAL], 0);
    f.ready[0] = true;
    f.update(100, 100);
    assert.strictEqual(f.started, false);
    f.update(100, 26_000);
    assert.strictEqual(f.started, true);
  });
  it("never lets a client run faster by sending more, and never loses a press", () => {
    const f = started();
    toBell(f);
    f.state.f[0].x = -0.7;
    f.state.f[1].x = 0.7;
    const t0 = f.state.tick;
    f.input(0, 1, Array.from({ length: 30 }, (_, i) => I(i === 20 ? 1 : 0, 0, 1)), 0);
    for (let i = 0; i < 12; i++) f.update(33.4, 1000 + i);
    assert.ok(f.state.tick - t0 <= 13);
    assert.strictEqual(f.state.f[0].s.thrown, 1);
    f.input(0, 5, [I(1), I(1)], 0); // old numbers again
    for (let i = 0; i < 12; i++) f.update(33.4, 2000 + i);
    assert.strictEqual(f.state.f[0].s.thrown, 1);
  });
  it("accepts a block that was in time on a 150 ms screen, and still punishes a late one", () => {
    // The defender sees everything 75 ms late and their input needs another 75 ms.
    const tryBlock = (reactTicks: number, lagged: boolean) => {
      const f = started();
      toBell(f);
      f.state.f[0].x = -0.75;
      f.state.f[1].x = 0.75;
      let bn = 1;
      let an = 1;
      let swungAt = -1;
      let hit = false;
      const wire: { at: number; from: number; input: number; seen: number }[] = [];
      for (let k = 0; k < 90; k++) {
        const t = f.state.tick;
        f.input(0, an++, [I(k === 50 ? 2 : 0)], t);
        const seen = t - (lagged ? 2 : 0); // what the defender's screen shows
        const block = swungAt >= 0 && seen >= swungAt + reactTicks ? 1 : 0;
        wire.push({ at: t + (lagged ? 2 : 0), from: bn++, input: I(0, block), seen: seen - (lagged ? 0 : 0) });
        while (wire.length && wire[0].at <= t) {
          const w = wire.shift()!;
          f.input(1, w.from, [w.input], w.seen);
        }
        const snap = f.update(33.4, 5000 + k);
        for (const e of snap?.e ?? []) {
          if (e.k === "swing") swungAt = f.state.tick;
          if (e.k === "hit") hit = true;
        }
      }
      return !hit;
    };
    assert.strictEqual(tryBlock(2, false), true, "no lag, quick block");
    assert.strictEqual(tryBlock(2, true), true, "150 ms ping, same quick block");
    assert.strictEqual(tryBlock(9, false), false, "no lag, slow block");
    assert.strictEqual(tryBlock(12, true), false, "150 ms ping, slow block");
  });
  it("gives a dropped player 20 seconds in total, then the fight is lost", () => {
    const f = started();
    toBell(f);
    f.drop(1, 10_000);
    const t = f.state.tick;
    f.update(1000, 15_000);
    assert.strictEqual(f.state.tick, t, "the fight waits");
    assert.strictEqual(f.secondsLeft(1, 15_000), 15);
    f.back(1, 15_000);
    f.drop(1, 40_000);
    assert.strictEqual(f.secondsLeft(1, 40_000), 15, "leaving again does not start over");
    f.update(34, 55_100);
    assert.deepStrictEqual([f.state.result?.winner, f.state.result?.method], [0, "FORFEIT"]);
  });
});

describe("the gym", () => {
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
  const matched = (...ps: Player[]) => until(() => ps.every((p) => p.got.matched.length));

  it("pairs waiting players, tells only them about the fight, and pays the winner once", async () => {
    const db = fakePlayers();
    const room = await gym(srv);
    const [a, b, c] = [await join(srv, room, { token: "account-a" }), await join(srv, room, { token: "account-b" }), await join(srv, room, {})];
    a.room.send("queue", { on: true });
    b.room.send("queue", { on: true });
    await matched(a, b);
    assert.deepStrictEqual([a.last("matched").corner, b.last("matched").corner], [0, 1]);
    a.room.send("ready");
    b.room.send("ready");
    await until(() => a.got.snap.length > 3);
    const f = [...room.fights.values()][0];
    f.state.f[1].hp[0] = 0.5;
    f.state.f[0].x = -0.7;
    f.state.f[1].x = 0.7;
    f.state.pt = 1;
    await until(() => f.state.phase === "fight");
    a.room.send("i", [f.ack(0) + 1, [I(1)], f.state.tick]);
    await until(() => a.got.reward.length && b.got.reward.length);
    assert.ok(a.last("snap").e.some((e: any) => e.k === "finish") || a.got.snap.some((s: any) => s.e.some((e: any) => e.k === "finish")));
    assert.strictEqual(c.got.snap.length, 0, "bystanders get no fight data");
    const r = a.last("reward");
    assert.ok(r.ok && r.res.won && r.res.ko);
    assert.ok(r.ribbons.includes("first_blood") && r.ribbons.includes("ten_second_ko"));
    assert.strictEqual(b.last("reward").res.won, false);
    assert.deepStrictEqual([db.docs.get("a").onlineWins, db.docs.get("b").losses], [1, 1]);
    assert.strictEqual(a.got.reward.length, 1);

    // Both press rematch: straight back in, same room.
    assert.ok((await a.room.request("rematch")).waiting);
    await until(() => b.got.rematch.length);
    assert.ok((await b.room.request("rematch")).ok);
    await until(() => a.got.matched.length === 2);
  });
  it("lets players challenge, decline and spectate", async () => {
    const room = await gym(srv);
    const [a, b, c] = await Promise.all([join(srv, room, {}), join(srv, room, {}), join(srv, room, {})]);
    assert.ok((await a.room.request("challenge", { to: b.id })).ok);
    await until(() => b.got.challenge.length);
    await b.room.request("answer", { from: a.id, yes: false });
    await until(() => a.got.declined.length);
    assert.strictEqual((await c.room.request("answer", { from: a.id, yes: true })).ok, false, "only the challenged player can answer");
    await a.room.request("challenge", { to: b.id });
    assert.ok((await b.room.request("answer", { from: a.id, yes: true })).ok);
    await matched(a, b);
    a.room.send("ready");
    b.room.send("ready");
    const w = await c.room.request("watch", { fight: a.last("matched").fight });
    assert.ok(w.ok);
    await until(() => c.got.snap.length > 2);
    b.room.send("quit");
    await until(() => c.got.over.length && a.got.over.length);
    assert.strictEqual(a.last("over").state.result.method, "FORFEIT");
  });
  it("offers a bot after 8 seconds and keeps searching", async function () {
    this.timeout(15000);
    const room = await gym(srv);
    const a = await join(srv, room, {});
    room.seats.get(a.id)!.profile.cup = 5; // no rookie any more: those get a cup opponent instead
    a.room.send("queue", { on: true });
    await until(() => room.seats.get(a.id)!.queuedAt);
    room.seats.get(a.id)!.queuedAt -= 8000;
    await until(() => a.got.offerBot.length);
    assert.ok((await a.room.request("botStart", { step: 0 })).ok);
    assert.ok(room.seats.get(a.id)!.queuedAt, "still in the queue during the bot fight");
  });
  it("lets a dropped fighter back into the same fight", async function () {
    this.timeout(15000);
    const room = await gym(srv);
    const [a, b] = await Promise.all([join(srv, room, {}), join(srv, room, {})]);
    a.room.send("queue", { on: true });
    b.room.send("queue", { on: true });
    await matched(a, b);
    a.room.send("ready");
    b.room.send("ready");
    await until(() => a.got.snap.length > 2);
    a.room.reconnection.minUptime = 0;
    a.room.connection.transport.ws?.terminate?.() ?? a.room.connection.close(4010);
    await until(() => b.got.away.some((m: any) => m.seconds > 0));
    // Two sockets, so either message can land first: wait for each one.
    await until(() => a.got.matched.length === 2, 9000);
    await until(() => b.got.away.at(-1).seconds === 0);
    assert.strictEqual(a.last("matched").late, true);
    const n = a.got.snap.length;
    await until(() => a.got.snap.length > n + 3);
  });
  it("checks a bot fight by replaying it, pays once, and refuses a made-up or instant one", async () => {
    const db = fakePlayers();
    const room = await gym(srv);
    const a = await join(srv, room, { token: "account-p" });
    assert.strictEqual((await a.room.request("botStart", { step: 7 })).ok, false, "locked fighter");
    const play = (setup: any) => {
      const s: any = createFight({ seed: setup.seed, modsA: setup.mods } as any);
      const bot = createBot(botFor(0, setup.seed) as any);
      const me = createBot({ style: "pressure", level: 1, seed: 4 });
      const log: number[] = [];
      while (s.phase !== "over") {
        const input = think(me, s, 0);
        pushLog(log, input);
        step(s, input, think(bot, s, 1));
      }
      return { s, log };
    };
    let setup = await a.room.request("botStart", { step: 0 });
    let { s, log } = play(setup);
    assert.strictEqual((await a.room.request("botEnd", { log })).reason, "invalid", "nobody finishes a fight in no time");
    setup = await a.room.request("botStart", { step: 0 });
    ({ s, log } = play(setup));
    room.seats.get(a.id)!.bot!.startedAt -= 600_000;
    const r = await a.room.request("botEnd", { log });
    assert.strictEqual(r.ok, true);
    assert.strictEqual(r.res.won, s.result.winner === 0);
    assert.strictEqual(db.docs.get("p").fights, 1);
    assert.strictEqual(db.docs.get("p").onlineWins, 0, "bot fights never count online");
    assert.strictEqual((await a.room.request("botEnd", { log })).ok, false, "paid once");
  });
  it("runs 25 fights between 50 players at 30 ticks a second", async function () {
    this.timeout(40000);
    const room = await gym(srv);
    const ps = await Promise.all(Array.from({ length: 50 }, () => join(srv, room, {})));
    for (const p of ps) p.room.send("queue", { on: true });
    await matched(...ps);
    assert.strictEqual(room.fights.size, 25);
    for (const p of ps) p.room.send("ready");
    await until(() => ps.every((p) => p.got.snap.length > 2));
    const seq = new Map(ps.map((p) => [p.id, 1]));
    const ticks0 = [...room.fights.values()].map((f) => f.state.tick);
    const t0 = Date.now();
    const cpu0 = process.cpuUsage();
    const ids = [...room.fights.keys()];
    while (Date.now() - t0 < 5000) {
      for (const p of ps) {
        const n = seq.get(p.id)!;
        p.room.send("i", [n, [I(Math.random() < 0.08 ? 1 + Math.floor(Math.random() * 5) : 0, 0, Math.random() * 2 - 1, 0)], p.last("snap").s[0]]);
        seq.set(p.id, n + 1);
      }
      await sleep(33);
    }
    const secs = (Date.now() - t0) / 1000;
    const cpu = process.cpuUsage(cpu0);
    const rates = ids.map((id, i) => ((room.fights.get(id)?.state.tick ?? NaN) - ticks0[i]) / secs).filter(Number.isFinite);
    const bytes = JSON.stringify(ps[0].last("snap")).length;
    console.log(`      tick rate ${Math.min(...rates).toFixed(1)}..${Math.max(...rates).toFixed(1)}, cpu ${(((cpu.user + cpu.system) / 1e6 / secs) * 100).toFixed(0)}% of a core (50 test clients included), snapshot ~${bytes} chars`);
    assert.ok(rates.length >= 19 && Math.min(...rates) > 28 && Math.max(...rates) < 32);
  });
});
