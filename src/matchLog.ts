import { getMatches } from "./db.js";

// One small record per online or sparring fight, to tune matchmaking with: rating gap, waiting
// time, how close it was, and whether each player searched again or left right after. Kept 90 days
// (index in db.ts). "leave" says when a new player went away: after how many fights and minutes,
// doing what, and whether they had just lost. Never shown to players, never in the way: a failed write is only a log line.
export interface MatchDoc { at: Date; kind: "quick" | "challenge" | "spar" | "cup" | "leave"; [field: string]: unknown }
export type Logged = Promise<unknown>; // the record's id, or null

export async function logMatch(doc: MatchDoc): Logged {
  try {
    return (await getMatches()?.insertOne(doc as any))?.insertedId ?? null;
  } catch (err) {
    console.warn("[matches] log failed", (err as Error)?.message);
    return null;
  }
}
export async function logAfter(match: Logged, corner: number, what: "again" | "left") {
  try {
    const _id = await match;
    if (_id) await getMatches()?.updateOne({ _id } as any, { $set: { [`after${corner}`]: what } });
  } catch (err) {
    console.warn("[matches] log failed", (err as Error)?.message);
  }
}
