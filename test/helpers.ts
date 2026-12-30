import type { Collection } from "mongodb";
import { ColyseusTestServer } from "@colyseus/testing";

import appConfig from "../src/app.config.js";
import { __setPlayersForTest, type PlayerDoc } from "../src/db.js";
import { __setVerifierForTest } from "../src/identity.js";
import type { GymRoom } from "../src/rooms/GymRoom.js";
import type { GymState } from "../src/rooms/schema/GymState.js";

export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
export async function until(what: () => unknown, ms = 4000) {
  const end = Date.now() + ms;
  while (!what()) {
    if (Date.now() > end) throw new Error(`timed out waiting for ${what}`);
    await sleep(10);
  }
}

// One test server for every file: booting the config twice in one mocha run breaks the second.
let server: Promise<ColyseusTestServer<typeof appConfig>> | null = null;
// (`boot` of the testing library always uses port 2568, but the files run side by side.)
export const testServer = () =>
  (server ??= (async () => {
    await (appConfig as any).listen(Number(process.env.TEST_PORT) || 2568);
    return new ColyseusTestServer<typeof appConfig>(appConfig as any);
  })());

// Just the Mongo calls the server makes.
export function fakePlayers(seed: PlayerDoc[] = []) {
  const docs = new Map<string, any>(seed.map((d) => [d._id, d]));
  const fake = {
    docs,
    down: false,
    async findOne(f: { _id: string }) {
      if (fake.down) throw new Error("down");
      return docs.has(f._id) ? structuredClone(docs.get(f._id)) : null;
    },
    async insertOne(d: any) {
      if (fake.down) throw new Error("down");
      if (docs.has(d._id)) throw new Error("duplicate key");
      docs.set(d._id, structuredClone(d));
    },
    async updateOne(f: any, u: any) {
      if (fake.down) throw new Error("down");
      const d = docs.get(f._id);
      if (!d || (f.rev !== undefined && d.rev !== f.rev) || (f.carriedTo && d.carriedTo)) return { matchedCount: 0 };
      Object.assign(d, structuredClone(u.$set));
      return { matchedCount: 1 };
    },
    find(f: any) {
      const [k, { $gt }] = Object.entries(f)[0] as any;
      let rows = [...docs.values()].filter((d) => d[k] > $gt);
      const c = {
        sort: (by: any) => ((rows = rows.sort((a, b) => b[Object.keys(by)[0]] - a[Object.keys(by)[0]])), c),
        limit: (n: number) => ((rows = rows.slice(0, n)), c),
        toArray: async () => rows,
      };
      return c;
    },
    async countDocuments(f: any) {
      const [k, { $gt }] = Object.entries(f)[0] as any;
      return [...docs.values()].filter((d) => d[k] > $gt).length;
    },
  };
  __setPlayersForTest(fake as unknown as Collection<PlayerDoc>);
  return fake;
}
// Tokens in tests look like "account-<account id>"; anything else is refused, like Bloxity would.
export const fakeLogin = () =>
  __setVerifierForTest(async (t) => (t.startsWith("account-") ? { userId: t.slice(8).split("+")[0], name: `Name ${t.slice(8)}`, pfp: "https://static.bloxity.io/p.png", outfit: "", carriedFrom: t.includes("+") ? [t.split("+")[1]] : [] } : null));

export interface Player { room: any; id: string; got: Record<string, any[]>; last: (k: string) => any }
const TYPES = ["hello", "profile", "leaderboard", "matched", "snap", "over", "reward", "challenge", "declined", "rematch", "away", "offerBot", "cup", "dethroned", "skipped", "wantsSkip", "free", "knobs", "trouble", "replaced"];
export async function join(srv: ColyseusTestServer<typeof appConfig>, room: any, options: any = {}): Promise<Player> {
  const c: any = await srv.connectTo(room, options);
  const got: Record<string, any[]> = Object.fromEntries(TYPES.map((t): [string, any[]] => [t, []]));
  for (const t of TYPES) c.onMessage(t, (m: any) => got[t].push(m));
  const p: Player = { room: c, id: c.sessionId, got, last: (k) => got[k].at(-1) };
  // The server may have answered before the handlers existed: wait on its own state.
  await until(() => (room as GymRoom).seats.get(p.id)?.loaded || got.trouble.length || options.noWait);
  await sleep(20);
  return p;
}
export const gym = async (srv: ColyseusTestServer<typeof appConfig>) => (await srv.createRoom<GymState>("gym", {})) as unknown as GymRoom & { roomId: string };
