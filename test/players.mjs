// Scripted players for trying the game with "other people" on a local server:
//   node test/players.mjs [count=1] [pingMs=0] [seconds=60] [level=0.4]
// Each one joins the gym, walks about, looks for fights, accepts challenges and fights.
import { Client } from "@colyseus/sdk";
import { createBot, think } from "../src/shared/bot.js";
import { unpackState } from "../src/shared/pack.js";
import { createFight } from "../src/shared/sim.js";
import { SHARED_VERSION } from "../src/shared/version.js";

const [count = 1, ping = 0, seconds = 60, level = 0.4] = process.argv.slice(2).map(Number);
const later = (fn) => (ping ? setTimeout(fn, ping / 2) : fn());
const results = [];

async function player(i) {
  const room = await new Client("http://localhost:2567").joinOrCreate("gym", { username: ["Lefty", "Moss", "Dot", "Brick", "Juno", "Pixel", "Rook", "Tank"][i % 8] + (i > 7 ? i : ""), version: SHARED_VERSION });
  const send = (t, m) => later(() => room.send(t, m));
  let fight = null;
  let n = 0;
  const bot = createBot({ style: ["pressure", "counter", "kicker", "defender"][i % 4], level, seed: i + 5 });
  for (const t of ["hello", "profile", "leaderboard", "reward", "away", "offerBot", "cup", "dethroned", "skipped", "declined", "free", "knobs", "trouble", "replaced"]) room.onMessage(t, () => {});
  room.onMessage("wantsSkip", () => send("skip"));
  room.onMessage("rematch", () => setTimeout(() => room.send("rematch"), 1500));
  room.onMessage("challenge", (m) => setTimeout(() => room.send("answer", { from: m.from, yes: true }), 800));
  room.onMessage("matched", (m) => {
    fight = { id: m.fight, me: m.corner, state: createFight({}), tick: 0 };
    n = m.ack ?? 0;
    setTimeout(() => send("ready"), 1500);
  });
  room.onMessage("snap", (m) => later(() => {
    if (!fight || m.f !== fight.id) return;
    unpackState(m.s, fight.state);
    fight.tick = fight.state.tick;
    fight.live = true;
  }));
  room.onMessage("over", (m) => {
    results.push(m.state.result.method);
    fight = null;
    setTimeout(() => room.send("queue", { on: true }), 4000);
  });
  let a = i;
  setInterval(() => {
    if (fight?.live) send("i", [++n, [think(bot, fight.state, fight.me)], fight.tick]);
    else if (!fight) {
      a += 0.02;
      if (Math.round(a * 50) % 3 === 0) room.send("pose", { x: Math.sin(a) * 4 + (i % 4) * 2 - 3, y: 0, z: Math.cos(a) * 3, yaw: a + Math.PI / 2, speed: 3 });
    }
  }, 1000 / 30);
  setTimeout(() => room.send("queue", { on: true }), 500);
  return room;
}
await Promise.all(Array.from({ length: count }, (_, i) => player(i)));
console.log(`${count} players in, ping ${ping} ms`);
setTimeout(() => {
  console.log("fights finished:", results.length, results.join(" "));
  process.exit(0);
}, seconds * 1000);
