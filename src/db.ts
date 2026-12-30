import { MongoClient, type Collection } from "mongodb";

import { LEADERBOARD_STATS } from "./constants.js";

// Bloxity Legion hosting injects MONGODB_URI per game+channel. A local `npm start` normally has no
// Mongo, so a missing or unreachable one degrades to "no persistence" rather than crashing.

// One player's save: the profile of shared/economy.js, stored flat, plus who and when. Only the
// server writes it. `rev` goes up by one per write and guards against two servers overwriting
// each other (profiles.ts).
export interface PlayerDoc {
  _id: string; // Bloxity account id (guests are never saved)
  username?: string;
  rev?: number;
  updatedAt?: Date;
  [field: string]: unknown;
}

let client: MongoClient | null = null;
let players: Collection<PlayerDoc> | null = null;

export async function connectDb(): Promise<void> {
  const uri = process.env.MONGODB_URI;
  if (!uri) {
    console.warn("[db] MONGODB_URI not set -- player progress will not persist");
    return;
  }
  try {
    client = new MongoClient(uri);
    await client.connect();
    // No dbName: the injected URI already points at this game+channel's database.
    players = client.db().collection<PlayerDoc>("players");
    console.log("[db] connected to MongoDB");
    for (const stat of LEADERBOARD_STATS) players.createIndex({ [stat]: -1 }).catch((err) => console.warn(`[db] index on ${stat} failed`, err));
  } catch (err) {
    console.warn("[db] connect failed -- player progress will not persist:", err);
    client = null;
    players = null;
  }
}

// Null whenever Mongo is unset or unreachable: every caller treats that as "skip persistence".
export function getPlayers(): Collection<PlayerDoc> | null {
  return players;
}

// Test-only seam.
export function __setPlayersForTest(fake: Collection<PlayerDoc> | null): void {
  players = fake;
}
