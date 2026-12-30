import assert from "assert";
import { __setFetchForTest, __setKnobsForTest, awardRibbons, cleanKnobs, KNOBS, multipliers, reportFight, videoItem } from "../src/bloxity.js";
import { __setPlayersForTest } from "../src/db.js";
import { __setVerifierForTest } from "../src/identity.js";
import { fakeLogin, fakePlayers, gym, join, testServer } from "./helpers.js";

const answer = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });

describe("bloxity", () => {
  let srv: Awaited<ReturnType<typeof testServer>>;
  before(async () => (srv = await testServer()));
  beforeEach(async () => {
    await srv.cleanup();
    fakeLogin();
  });
  afterEach(() => {
    __setFetchForTest(null);
    __setKnobsForTest({});
    __setPlayersForTest(null);
    __setVerifierForTest(null);
  });

  it("does nothing without a report token and survives a failing service", async () => {
    let calls = 0;
    __setFetchForTest(async () => (calls++, answer({})));
    await awardRibbons("u", ["first_blood"]);
    assert.strictEqual(calls, 0);
    __setFetchForTest(async () => { throw new Error("no network"); }, "tok");
    await awardRibbons("u", ["first_blood"]);
  });
  it("reports online wins with the documented ids, and never a forfeit", async () => {
    const sent: any[] = [];
    __setFetchForTest(async (url, init) => (sent.push([url, JSON.parse(String(init?.body))]), answer({ ok: true })), "tok");
    const p: any = { onlineStreak: 3, onlineKos: 7 };
    await reportFight("abc", p, { won: true, ko: true } as any, { result: { method: "KO", total: 240 } } as any);
    assert.ok(sent[0][0].endsWith("/v1/leaderboards/hosted/ragdoll-mma-club/report"));
    assert.deepStrictEqual(sent[0][1].scores, [
      { board: "weekly-wins", score: 1, userId: "legion_abc" }, { board: "win-streak", score: 3, userId: "legion_abc" },
      { board: "knockouts", score: 7, userId: "legion_abc" }, { board: "fastest-ko", score: 8000, userId: "legion_abc" },
    ]);
    await reportFight("abc", p, { won: true, ko: false } as any, { result: { method: "FORFEIT", total: 1 } } as any);
    assert.strictEqual(sent.length, 1);
  });
  it("keeps every knob inside its range, at the lowest, highest and broken values", () => {
    const low = cleanKnobs(Object.fromEntries(KNOBS.map((k) => [k.key, "min" in k ? -99 : "nonsense"])));
    const high = cleanKnobs(Object.fromEntries(KNOBS.map((k) => [k.key, "max" in k ? 1e9 : null])));
    for (const k of KNOBS) {
      assert.strictEqual(low[k.key], "min" in k ? k.min : k.default);
      assert.strictEqual(high[k.key], "max" in k ? k.max : k.default);
    }
    __setKnobsForTest({ coinsMultiplier: 3, xpMultiplier: 0.1 });
    assert.deepStrictEqual(multipliers(), { cash: 3, xp: 1 });
  });
  it("gives a video item only for a verified token of the same player, one step per video", async () => {
    const db = fakePlayers();
    const used = new Set<string>();
    __setFetchForTest(async (_url, init) => {
      const { rewardToken } = JSON.parse(String(init?.body));
      if (used.has(rewardToken)) return answer({ valid: false, reason: "unknown" });
      used.add(rewardToken);
      const [userId, placement] = rewardToken.split("|");
      return answer({ valid: true, userId, placement });
    });
    const room = await gym(srv);
    const a = await join(srv, room, { token: "account-v" });
    const send = (token: string) => a.room.request("video", { token, id: "champ-shorts" });
    assert.strictEqual((await send("other|item-neon-gloves|1")).ok, false, "someone else's token");
    assert.strictEqual((await send("v|item-made-up|1")).ok, false);
    for (let i = 1; i < 4; i++) assert.strictEqual((await send(`v|item-neon-gloves|${i}`)).progress, i);
    assert.strictEqual((await send("v|item-neon-gloves|3")).ok, false, "a token pays once");
    const done = await send("v|item-neon-gloves|4");
    assert.ok(done.done && db.docs.get("v").owned.includes("gl-neon"));
    assert.strictEqual((await send("v|double-cash|1")).reason, "none", "no fight to double");
    assert.strictEqual(videoItem("item-fight-crate")?.videos, 1);
    // GET UP: only inside a bot fight; otherwise it is kept for the next one.
    assert.strictEqual((await send("v|revive|1")).reason, "later");
    assert.strictEqual((await a.room.request("botStart", { step: 0 })).revives, 1);
  });
});
