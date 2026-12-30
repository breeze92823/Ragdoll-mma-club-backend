import { seasonOf } from "./shared/progress.js";

// How good a player is, and how sure we are of it (Glicko-2, one fight at a time), plus the little
// history that matchmaking needs. Lives in the save as `mm` and is never sent to a client.
export interface Matching {
  r: number; // skill
  rd: number; // uncertainty: large for new and returning players, so they move faster
  vol: number;
  n: number; // rated fights
  at: number; // last rated fight, epoch ms
  run: number; // rated fights won (+) or lost (-) in a row
  hard: boolean; // the last opponent was clearly stronger
  cup: number; // how good the next Rookie Cup opponent is; below 0 is slower than any career fighter
  spar: number; // how much harder or easier than the rating says sparring bots should be
  recent: [string, number][]; // last opponents, newest first: [who, when]
  met: { day: number; list: [string, number][] }; // fights per opponent today
  rivals: Rival[];
}
export interface Rival { id: string; close: number; wins: number; losses: number; last: number }

const SCALE = 173.7178;
const TAU = 0.5;
export const START_RD = 220;
const MIN_RD = 45;
const DAY = 86_400_000;
const RUST = 18; // uncertainty gained while away (per square root of a day)
export const NEWCOMER_FIGHTS = 10;
export const FULL_PAY_FIGHTS = 3; // a day, against the same person
export const RIVAL_FIGHTS = 2; // close fights that make a rivalry
const REMEMBERED = 60;
const RIVALS = 20;

const num = (v: unknown, or: number, min: number, max: number) => (typeof v === "number" && Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : or);
const text = (v: unknown): v is string => typeof v === "string" && v.length > 0 && v.length < 200;
const pairs = (v: unknown, max: number): [string, number][] => (Array.isArray(v) ? v.filter((x) => Array.isArray(x) && text(x[0]) && Number.isFinite(x[1])).slice(0, max).map((x) => [x[0], x[1]]) : []);

export function readMatching(doc: any): Matching {
  return {
    r: num(doc?.r, 1300, 100, 4000),
    rd: num(doc?.rd, START_RD, MIN_RD, START_RD),
    vol: num(doc?.vol, 0.06, 0.01, 0.2),
    n: Math.floor(num(doc?.n, 0, 0, 1e9)),
    at: num(doc?.at, 0, 0, 1e14),
    run: Math.trunc(num(doc?.run, 0, -1e6, 1e6)),
    hard: doc?.hard === true,
    cup: num(doc?.cup, -0.6, -1.2, 0.4),
    spar: num(doc?.spar, 0, -0.4, 0.4),
    recent: pairs(doc?.recent, 3),
    met: { day: num(doc?.met?.day, 0, 0, 1e9), list: pairs(doc?.met?.list, REMEMBERED) },
    rivals: (Array.isArray(doc?.rivals) ? doc.rivals : []).filter((x: any) => text(x?.id)).slice(0, RIVALS)
      .map((x: any) => ({ id: x.id, close: num(x.close, 0, 0, 1e6), wins: num(x.wins, 0, 0, 1e6), losses: num(x.losses, 0, 0, 1e6), last: num(x.last, 0, 0, 1e14) })),
  };
}

// Skill right now. Before the first rated fight the career says a little about it; time away makes
// it less certain, and every new season pulls everybody a quarter of the way back to the middle.
export function skillOf(mm: Matching, careerStep: number, now: number): { r: number; rd: number } {
  if (!mm.n) return { r: 1300 + 20 * Math.min(20, careerStep), rd: START_RD };
  const days = Math.max(0, now - mm.at) / DAY;
  const seasons = seasonOf(now) - seasonOf(mm.at);
  const rd = Math.min(START_RD, Math.sqrt(mm.rd ** 2 + RUST ** 2 * days));
  return seasons > 0 ? { r: 1300 + (mm.r - 1300) * 0.75 ** seasons, rd: Math.max(rd, 110) } : { r: mm.r, rd };
}

// Glickman's Glicko-2 for a single game. score: 1 win, 0.5 draw, 0 loss.
export function glicko(me: { r: number; rd: number; vol: number }, foe: { r: number; rd: number }, score: number) {
  const phi = me.rd / SCALE;
  const g = 1 / Math.sqrt(1 + (3 * (foe.rd / SCALE) ** 2) / Math.PI ** 2);
  const e = 1 / (1 + Math.exp((-g * (me.r - foe.r)) / SCALE));
  const v = 1 / (g * g * e * (1 - e));
  const delta = v * g * (score - e);
  const a = Math.log(me.vol ** 2);
  const f = (x: number) => (Math.exp(x) * (delta ** 2 - phi ** 2 - v - Math.exp(x))) / (2 * (phi ** 2 + v + Math.exp(x)) ** 2) - (x - a) / TAU ** 2;
  let A = a;
  let B: number;
  if (delta ** 2 > phi ** 2 + v) B = Math.log(delta ** 2 - phi ** 2 - v);
  else {
    let k = 1;
    while (f(a - k * TAU) < 0 && k < 50) k++;
    B = a - k * TAU;
  }
  let fA = f(A);
  let fB = f(B);
  for (let i = 0; Math.abs(B - A) > 1e-6 && i < 60; i++) {
    const C = A + ((A - B) * fA) / (fB - fA);
    const fC = f(C);
    if (fC * fB <= 0) {
      A = B;
      fA = fB;
    } else fA /= 2;
    B = C;
    fB = fC;
  }
  const vol = Math.exp(A / 2);
  const next = 1 / Math.sqrt(1 / (phi ** 2 + vol ** 2) + 1 / v);
  return {
    r: Math.min(4000, Math.max(100, me.r + SCALE * next ** 2 * g * (score - e))),
    rd: Math.min(START_RD, Math.max(MIN_RD, next * SCALE)),
    vol: Math.min(0.2, Math.max(0.01, vol)),
  };
}

// Where a skill belongs on the visible ladder (rank points, shared/progress.js), and who is clearly
// the stronger one.
export const rankTarget = (r: number) => Math.max(0, (r - 1100) * 1.6);
export const UNDERDOG_GAP = 150;

const dayOf = (now: number) => Math.floor(now / DAY);
export const metToday = (mm: Matching, who: string, now: number) => (mm.met.day === dayOf(now) ? (mm.met.list.find((x) => x[0] === who)?.[1] ?? 0) : 0);
// Fighting the same person over and over pays less and less.
export const payShare = (before: number) => (before < FULL_PAY_FIGHTS ? 1 : before < FULL_PAY_FIGHTS + 2 ? 0.5 : 0.25);

export const rivalOf = (mm: Matching, who: string) => mm.rivals.find((x) => x.id === who && x.close >= RIVAL_FIGHTS) ?? null;

export interface Outcome { who: string; foe: { r: number; rd: number }; score: number; quit: boolean; close: boolean; rated: boolean; careerStep: number; now: number }
// Books a finished online fight. Returns true when it turned the two into rivals.
export function record(mm: Matching, o: Outcome): boolean {
  if (mm.met.day !== dayOf(o.now)) mm.met = { day: dayOf(o.now), list: [] };
  const count = metToday(mm, o.who, o.now) + 1;
  mm.met.list = [[o.who, count] as [string, number], ...mm.met.list.filter((x) => x[0] !== o.who)].slice(0, REMEMBERED);
  mm.recent = [[o.who, o.now] as [string, number], ...mm.recent.filter((x) => x[0] !== o.who)].slice(0, 3);
  if (!o.rated) return false;

  const me = skillOf(mm, o.careerStep, o.now);
  Object.assign(mm, glicko({ ...me, vol: mm.vol }, o.foe, o.score));
  mm.n++;
  mm.at = o.now;
  mm.hard = o.foe.r - me.r >= UNDERDOG_GAP;
  // Giving up never buys an easier opponent.
  if (o.score === 1) mm.run = Math.max(0, mm.run) + 1;
  else mm.run = o.score === 0 && !o.quit ? Math.min(0, mm.run) - 1 : 0;

  let v = mm.rivals.find((x) => x.id === o.who);
  if (!v) {
    if (!o.close) return false;
    v = { id: o.who, close: 0, wins: 0, losses: 0, last: 0 };
    // Full: forget whoever was not a rival yet first, then the oldest.
    if (mm.rivals.length >= RIVALS) {
      const rank = (x: Rival) => (x.close >= RIVAL_FIGHTS ? 1e14 : 0) + x.last;
      mm.rivals.splice(mm.rivals.indexOf(mm.rivals.reduce((a, b) => (rank(b) < rank(a) ? b : a))), 1);
    }
    mm.rivals.push(v);
  }
  if (o.close) v.close++;
  if (o.score === 1) v.wins++;
  else if (o.score === 0) v.losses++;
  v.last = o.now;
  return o.close && v.close === RIVAL_FIGHTS;
}

// Sparring: a bot about as good as the player, corrected by how the last ones went.
export const sparLevel = (r: number, spar: number) => Math.round(Math.min(1, Math.max(0.05, (r - 1250) / 1000 + spar)) * 100) / 100;
// Rookie Cup: up after a win, easier after a loss. Only between fights, and only how well the bot
// fights, never its health or damage. Measured: pressing random buttons wins about nine in ten
// against -0.6 and four in ten against 0, where a run of wins has its final.
export function recordCup(mm: Matching, won: boolean, draw: boolean) {
  if (!draw) mm.cup = Math.round(Math.min(0.4, Math.max(-1.2, mm.cup + (won ? 0.15 : -0.2))) * 100) / 100;
}
export function recordSpar(mm: Matching, won: boolean, draw: boolean) {
  if (!draw) mm.spar = Math.min(0.4, Math.max(-0.4, mm.spar + (won ? 0.04 : -0.06)));
}
