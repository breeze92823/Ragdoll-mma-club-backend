import { API_URL, GAME_ID, REPORT_TOKEN } from "./constants.js";
import { RIBBONS, VIDEO_ITEMS, type FightState, type Profile, type Settled } from "./economy.js";

// Server-to-server calls to Bloxity: leaderboards, ribbons, live events (knobs) and watched-video
// checks. Everything here is optional: without BLOXITY_REPORT_TOKEN (local play) the calls are
// skipped, and a failing one never reaches the game.
const hosted = (kind: string, call: string) => `${API_URL}/v1/${kind}/hosted/${encodeURIComponent(GAME_ID)}/${call}`;
const legion = (userId: string) => `legion_${userId}`;
type Fetcher = (url: string, init?: RequestInit) => Promise<Response>;
const SLUG = process.env.BLOXITY_GAME_SLUG || "";
const slug = SLUG ? { gameSlug: SLUG } : {};
let fetcher: Fetcher = (url, init) => fetch(url, init);
let token = REPORT_TOKEN;

async function call(url: string, body?: unknown, auth = true): Promise<any | null> {
  if (auth && !token) return null;
  try {
    const res = await fetcher(url, {
      method: body === undefined ? "GET" : "POST",
      headers: { "Content-Type": "application/json", ...(auth && { Authorization: `Bearer ${token}` }) },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) {
      console.warn(`[bloxity] ${url.replace(API_URL, "")} answered ${res.status}`);
      return res.status === 401 || res.status === 403 ? { denied: true } : null;
    }
    return await res.json().catch(() => ({}));
  } catch (err) {
    console.warn(`[bloxity] ${url.replace(API_URL, "")} failed`, (err as Error)?.message);
    return null;
  }
}

// --- Leaderboards: online fights only. Ids are permanent once declared. ---
export const BOARDS = [
  { id: "weekly-wins", label: "Online wins this week", order: "desc", mode: "sum", format: "number", reset: "weekly" },
  { id: "knockouts", label: "Total knockouts", order: "desc", mode: "best", format: "number", reset: "none" },
  { id: "win-streak", label: "Best win streak", order: "desc", mode: "best", format: "number", reset: "none" },
  { id: "fastest-ko", label: "Fastest knockout", order: "asc", mode: "best", format: "time", reset: "none" },
];
export async function reportFight(userId: string, p: Profile, r: Settled, s: FightState) {
  if (!r.won || s.result?.method === "FORFEIT") return;
  const scores = [{ board: "weekly-wins", score: 1 }, { board: "win-streak", score: p.onlineStreak }];
  if (r.ko) scores.push({ board: "knockouts", score: p.onlineKos }, { board: "fastest-ko", score: Math.round((s.result!.total / 30) * 1000) });
  await call(hosted("leaderboards", "report"), { boards: BOARDS, scores: scores.map((x) => ({ ...x, userId: legion(userId) })) });
}

// --- Ribbons ---
export async function awardRibbons(userId: string, keys: string[]) {
  await call(hosted("game-badges", "award"), { ...slug, awards: keys.map((key) => ({ userId: legion(userId), key })) });
}
export async function ownedRibbons(userId: string): Promise<string[] | null> {
  const res = await call(hosted("game-badges", "owned"), { ...slug, userIds: [legion(userId)] });
  const mine = res?.owned?.[legion(userId)] ?? res?.owned?.[userId];
  return Array.isArray(mine) ? mine.filter((k: unknown) => typeof k === "string") : null;
}

// --- Events and knobs: every value inside these ranges must work in the game. ---
export const KNOBS = [
  { key: "coinsMultiplier", label: "Cash multiplier", describe: "Every fight pays this many times the Cash", kind: "multiplier", group: "reward", role: "coins", min: 1, max: 3, step: 0.5, default: 1, visible: true, tags: ["generous", "any", "weekend"] },
  { key: "xpMultiplier", label: "XP multiplier", describe: "Every fight gives this many times the XP", kind: "multiplier", group: "reward", role: "xp", min: 1, max: 3, step: 0.5, default: 1, visible: true, tags: ["generous", "any", "weekend"] },
  { key: "koPower", label: "Knockout power", describe: "How far a knocked out fighter flies. Only for show, it never changes a result", kind: "number", group: "look", min: 0.5, max: 3, step: 0.5, default: 1, visible: true, tags: ["chaotic", "any"] },
  { key: "crowdEnergy", label: "Crowd energy", describe: "How wild the crowd goes", kind: "number", group: "look", min: 0.3, max: 2, step: 0.1, default: 1, tags: ["festive", "any"] },
  { key: "arenaLight", label: "Arena light colour", describe: "Colour of the light sweeping over the crowd", kind: "color", group: "look", default: "#5a78ff", tags: ["festive", "christmas", "halloween"] },
  { key: "confetti", label: "Confetti", describe: "Confetti falls in the arena between rounds and before fights", kind: "toggle", group: "look", default: false, tags: ["festive", "any"] },
] as const;
type Values = Record<string, number | string | boolean>;
const defaults = (): Values => Object.fromEntries(KNOBS.map((k) => [k.key, k.default]));
let values = defaults();
let events: unknown[] = [];
const watchers = new Set<() => void>();

// A value from outside is used only if it fits its knob.
export function cleanKnobs(raw: unknown): Values {
  const out = defaults();
  const src = (raw ?? {}) as Values;
  for (const k of KNOBS) {
    const v = src[k.key];
    if ("min" in k) {
      const n = Number(v);
      if (v !== null && v !== "" && Number.isFinite(n)) out[k.key] = Math.min(k.max, Math.max(k.min, n));
    } else if (k.kind === "color") {
      if (typeof v === "string" && /^#[0-9a-f]{6}$/i.test(v)) out[k.key] = v;
    } else if (typeof v === "boolean") out[k.key] = v;
  }
  return out;
}
export const live = () => ({ values, events });
export const multipliers = () => ({ cash: values.coinsMultiplier as number, xp: values.xpMultiplier as number });
export function onKnobs(fn: () => void) {
  watchers.add(fn);
  return () => watchers.delete(fn);
}
async function pollKnobs() {
  const res = await call(`${hosted("game-events", "active")}${SLUG ? `?gameSlug=${encodeURIComponent(SLUG)}` : ""}`);
  if (res && !res.denied) {
    const next = cleanKnobs(res.knobs);
    const list = Array.isArray(res.events) ? res.events.slice(0, 5).map((e: any) => ({ id: String(e?.id ?? ""), name: String(e?.name ?? "").slice(0, 60), endsAt: e?.endsAt ?? null })) : [];
    if (JSON.stringify([next, list]) !== JSON.stringify([values, events])) {
      values = next;
      events = list;
      for (const fn of watchers) fn();
    }
  }
  setTimeout(pollKnobs, Math.max(15, Number(res?.pollSeconds) || 60) * 1000).unref();
}

// --- Video rewards ---
// Bloxity's admins decide which items are on and how many videos each costs; what is declared here
// is only the starting point.
type VideoItem = (typeof VIDEO_ITEMS)[number];
let config: { items?: { id: string; videos?: number; enabled?: boolean }[]; revive?: { enabled?: boolean } } | null = null;
export function videoItem(placement: string): VideoItem | null {
  const it = VIDEO_ITEMS.find((v) => placement === `item-${v.id}`);
  if (!it) return null;
  const c = config?.items?.find((x) => x.id === it.id);
  if (c?.enabled === false) return null;
  return { ...it, videos: Number.isInteger(c?.videos) && c!.videos! > 0 ? c!.videos! : it.videos };
}
async function pollVideos() {
  const res = await call(`${API_URL}/v1/video-rewards/${encodeURIComponent(SLUG || GAME_ID)}`, undefined, false);
  if (res?.config) config = res.config; // a failed call keeps the last good answer
  setTimeout(pollVideos, 60_000).unref();
}
export async function verifyReward(rewardToken: unknown): Promise<{ userId: string; placement: string } | null> {
  // userId is "" for a platform guest.
  if (typeof rewardToken !== "string" || !rewardToken || rewardToken.length > 4096) return null;
  // Bloxity burns the token on this call, so a copy of it pays nothing.
  const res = await call(`${API_URL}/v1/ads/reward/verify`, { gameSlug: SLUG || GAME_ID, rewardToken }, false);
  if (!res?.valid || typeof res.placement !== "string") return null;
  return { userId: String(res.userId ?? "").replace(/^legion_/, ""), placement: res.placement };
}

// Called once when the server starts.
export async function declareAll() {
  if (!token) {
    console.log("[bloxity] no BLOXITY_REPORT_TOKEN: leaderboards, ribbons and events are off");
    return;
  }
  // Each declaration is repeated every 30 s until Bloxity has taken it.
  const declare = async (what: string, url: string, body: unknown): Promise<void> => {
    const res = await call(url, body);
    if (!res) return void setTimeout(() => void declare(what, url, body), 30_000).unref();
    if (res.denied) return; // this server may not declare (dev channel or a wrong token)
    const refused = res.rejected;
    if (refused && Object.keys(refused).length) console.warn(`[bloxity] ${what} refused`, JSON.stringify(refused));
    else console.log(`[bloxity] ${what} declared`);
  };
  await Promise.all([
    declare("leaderboards", hosted("leaderboards", "report"), { boards: BOARDS, scores: [] }),
    declare("ribbons", hosted("game-badges", "declare"), { ...slug, badges: RIBBONS }),
    declare("knobs", hosted("game-events", "declare"), { ...slug, knobs: KNOBS }),
    declare("video rewards", hosted("video-rewards", "declare"), { gameSlug: SLUG || GAME_ID, revive: true, items: VIDEO_ITEMS.map(({ give: _give, ...v }) => v) }),
  ]);
  void pollKnobs();
  void pollVideos();
}
export function __setFetchForTest(f: Fetcher | null, t = "") {
  fetcher = f ?? ((url, init) => fetch(url, init));
  token = t;
}
export function __setKnobsForTest(raw: unknown) {
  values = cleanKnobs(raw);
}
