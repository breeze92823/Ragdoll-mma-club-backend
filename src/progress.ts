import { CASH_MAX, FIGHTS_MAX, XP_MAX } from "./constants.js";
import type { PlayerDoc } from "./db.js";

export function finite(v: unknown): v is number {
  return typeof v === "number" && Number.isFinite(v);
}
export function clampInt(v: number, max: number, min = 0): number {
  return Math.min(max, Math.max(min, Math.floor(v)));
}

// A player's career numbers. The server is the only writer: no client message carries any of
// these, they change only through rewards the server itself decided (GymRoom `reward`).
export interface Progress {
  cash: number;
  xp: number;
  wins: number;
  losses: number;
  knockouts: number;
  bestStreak: number;
}

const LIMITS: Record<keyof Progress, number> = {
  cash: CASH_MAX,
  xp: XP_MAX,
  wins: FIGHTS_MAX,
  losses: FIGHTS_MAX,
  knockouts: FIGHTS_MAX,
  bestStreak: FIGHTS_MAX,
};

// The progress in a saved doc, bounded (null / missing / damaged fields = 0).
export function readProgress(doc: Partial<PlayerDoc> | null): Progress {
  const out = {} as Progress;
  for (const key of Object.keys(LIMITS) as (keyof Progress)[]) {
    const v = doc?.[key];
    out[key] = finite(v) ? clampInt(v, LIMITS[key]) : 0;
  }
  return out;
}
