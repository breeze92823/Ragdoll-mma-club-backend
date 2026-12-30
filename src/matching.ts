import { NEWCOMER_FIGHTS, rivalOf, type Matching } from "./rating.js";

// Who fights whom. Pure: the room says who is searching and who is likely to be back soon, this
// answers with the pairs to start now. It only ever chooses between opponents; it never touches a
// fight itself.
export interface Seeker { who: string; r: number; mm: Matching; waited: number } // waited: ms
export interface Returning extends Seeker { eta: number } // ms until they probably search again
export interface Pair<T> { a: T; b: T; gap: number; cost: number }

export const HOLD_MS = 10_000; // nobody waits longer than this for a better opponent
const POOR = 150; // a pair above this cost is worth waiting for something better
const BETTER = 100; // ... if it would be at least this much better
const REPEAT = [250, 150, 80]; // the last opponent, the one before...
const REPEAT_MS = 30 * 60_000;

// The rating gap a player accepts after waiting: 100, then up to 300 at 8 s, then ever wider.
export function gapAllowed(waited: number) {
  const s = waited / 1000;
  return s <= 3 ? 100 : s <= 8 ? 100 + (s - 3) * 40 : 300 + (s - 8) * 50;
}
// After two losses in a row look a little lower, after two wins a little higher: 75 points at most.
export function wish(run: number) {
  const n = Math.abs(run);
  return n < 2 ? 0 : Math.sign(run) * (n === 2 ? 50 : 75);
}
function repeat(a: Seeker, b: Seeker, now: number) {
  const cost = (x: Seeker, y: Seeker) => {
    const i = x.mm.recent.findIndex(([who, at]) => who === y.who && now - at < REPEAT_MS);
    return i < 0 ? 0 : REPEAT[i];
  };
  return Math.max(cost(a, b), cost(b, a));
}
// Lower is better.
export function costOf(a: Seeker, b: Seeker, now: number) {
  const gap = Math.abs(a.r - b.r);
  let cost = (Math.abs(b.r - a.r - wish(a.mm.run)) + Math.abs(a.r - b.r - wish(b.mm.run))) / 2;
  const again = repeat(a, b, now);
  cost += again;
  const lower = a.r < b.r ? a : b;
  if (lower.mm.hard) cost += gap / 2; // not two hard ones in a row
  if (!again && (rivalOf(a.mm, b.who) || rivalOf(b.mm, a.who))) cost -= 60;
  return cost;
}
function allowed(a: Seeker, b: Seeker, now: number) {
  const gap = Math.abs(a.r - b.r);
  if (gap > 300 && (a.mm.n < NEWCOMER_FIGHTS || b.mm.n < NEWCOMER_FIGHTS)) return false;
  return gap + repeat(a, b, now) <= (gapAllowed(a.waited) + gapAllowed(b.waited)) / 2;
}

export function choosePairs<T extends Seeker>(seekers: T[], returning: Returning[], now: number, held = new Set<string>()): Pair<T>[] {
  const options: (Pair<T> & { order: number })[] = [];
  for (let i = 0; i < seekers.length; i++) {
    for (let j = i + 1; j < seekers.length; j++) {
      const [a, b] = seekers[i].waited >= seekers[j].waited ? [seekers[i], seekers[j]] : [seekers[j], seekers[i]];
      if (!allowed(a, b, now)) continue;
      const cost = costOf(a, b, now);
      options.push({ a, b, gap: Math.abs(a.r - b.r), cost, order: cost - Math.min(120, a.waited / 250) });
    }
  }
  options.sort((x, y) => x.order - y.order);
  const taken = new Set<Seeker>();
  const out: Pair<T>[] = [];
  for (const { order: _order, ...p } of options) {
    if (taken.has(p.a) || taken.has(p.b)) continue;
    // A poor match, and somebody better is about to be free: give it a moment.
    const left = HOLD_MS - p.a.waited;
    if (p.cost > POOR && left > 0 && returning.some((r) => r.eta <= left && [p.a, p.b].some((s) => allowed({ ...s, waited: s.waited + r.eta }, { ...r, waited: 0 }, now + r.eta) && costOf(s, r, now + r.eta) <= p.cost - BETTER))) {
      held.add(p.a.who).add(p.b.who);
      continue;
    }
    taken.add(p.a);
    taken.add(p.b);
    out.push(p);
  }
  return out;
}
