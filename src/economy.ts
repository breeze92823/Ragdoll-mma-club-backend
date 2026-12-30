// Types for the shared rules (src/shared is plain JavaScript, copied from the frontend).
import * as economy from "./shared/economy.js";
import * as sim from "./shared/sim.js";
import * as replay from "./shared/replay.js";
import * as pack from "./shared/pack.js";
import { readMatching, type Matching } from "./rating.js";
import * as progress from "./shared/progress.js";
import { SHARED_VERSION } from "./shared/version.js";

export interface Profile {
  cash: number; xp: number; wins: number; losses: number; knockouts: number; streak: number; bestStreak: number;
  onlineWins: number; onlineKos: number; onlineStreak: number; fastestKo: number; step: number; crates: number; rev: number;
  up: Record<string, number>; gear: Record<string, string>; owned: string[]; ribbons: string[]; videos: Record<string, number>;
  mm: Matching; // hidden: rating.ts
  [k: string]: any;
}
export interface FightState { tick: number; phase: string; round: number; clock: number; down: number; revives: number; result: null | { winner: number; method: string; total: number }; f: any[]; [k: string]: any }
export type FightEvent = { k: string; i?: number; id?: number; [k: string]: any };
export interface Settled { won: boolean; draw: boolean; ko: boolean; cash: number; xp: number; belt: string | null; [k: string]: any }

export const readProfile = (doc: any, now: number): Profile => ({ ...(economy.readProfile as any)(doc, now), mm: readMatching(doc?.mm) });
export const act = economy.act as unknown as (p: Profile, action: unknown, now: number, rand?: () => number) => { ok: boolean; reason?: string; [k: string]: any };
export const give = economy.give as unknown as (p: Profile, r: unknown, now: number) => any;
export const settleFight = economy.settleFight as unknown as (p: Profile, s: FightState, me: number, o: { mode: string; foeStep?: number; now: number; mult?: { cash?: number; xp?: number }; share?: number; cup?: boolean; rank?: { target: number } | null; underdog?: boolean; bounty?: number }) => Settled;
export const ribbonsFor = economy.ribbonsFor as unknown as (p: Profile, s: FightState, me: number, r: Settled) => string[];
export const modsFor = economy.modsFor as unknown as (up: Record<string, number>, online?: boolean) => Record<string, number>;
export const levelOf = economy.levelOf as (xp: number) => { level: number };
export const careerLevel = progress.careerLevel as (step: number, prestige: number) => number | undefined;
export const inCup = economy.inCup as unknown as (p: Profile) => boolean;
export const CUP_FIGHTS = economy.CUP.length;
export const RIBBONS = economy.RIBBONS;
export const VIDEO_ITEMS = economy.VIDEO_ITEMS as { id: string; name: string; description: string; videos: number; kind: string; best: boolean; give: any }[];

export const sparFoe = replay.sparFoe as (level: number, rand?: () => number) => number;
export const createFight = sim.createFight as unknown as (o: any) => FightState;
export const step = sim.step as unknown as (s: FightState, a: number, b: number) => FightEvent[];
export const forfeit = sim.forfeit as unknown as (s: FightState, loser: number) => FightEvent[];
export const { NO_INPUT, cleanInput, inPress, withoutPress } = sim;
export const packState = pack.packState as unknown as (s: FightState) => unknown[];
export const replayFight = replay.replayFight as unknown as (setup: any, log: unknown) => FightState | null;
export { SHARED_VERSION };
