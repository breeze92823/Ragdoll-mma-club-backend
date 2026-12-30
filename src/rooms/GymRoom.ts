import { Room, type Client } from "colyseus";

import * as bloxity from "../bloxity.js";
import { BOUNTY, CHALLENGE_SECONDS, CHAMPION_STREAK, CUP_SEARCH_SECONDS, EMOTE_MAX_LEN, LEADERBOARD_EVERY_MS, NEW_PLAYER_FIGHTS, OUTFIT_MAX_LEN, QUEUE_BOT_SECONDS, RECONNECT_SECONDS, ROOM_MAX_CLIENTS, TICK_MS } from "../constants.js";
import { cupFoe } from "../cup.js";
import { CUP_FIGHTS, SHARED_VERSION, act, careerLevel, give, levelOf, modsFor, readProfile, replayFight, ribbonsFor, settleFight, sparFoe, type FightState, type Profile, type Settled } from "../economy.js";
import { cleanName, cleanPfp, verifyToken, type Account } from "../identity.js";
import { ranksOf, topBoards } from "../leaderboard.js";
import { LiveFight } from "../liveFight.js";
import { choosePairs, type Returning, type Seeker } from "../matching.js";
import { logAfter, logMatch, type Logged } from "../matchLog.js";
import { applyAvatar, applyPose } from "../presence.js";
import { loadProfile, saveProfile } from "../profiles.js";
import { FULL_PAY_FIGHTS, metToday, UNDERDOG_GAP, payShare, rankTarget, record, recordCup, recordSpar, rivalOf, skillOf, sparLevel } from "../rating.js";
import { RULES } from "../shared/moves.js";
import { FightInfo, GymState, PlayerState } from "./schema/GymState.js";

// Everything the server knows about one connection.
interface Seat {
  client: Client;
  p: PlayerState;
  account: Account | null; // null = guest
  guestId: string;
  profile: Profile;
  loaded: boolean; // false until the save has been read: nothing is paid or written before
  job: Promise<unknown>; // profile changes run one after another
  epoch: number; // goes up when the identity changes, so late answers are dropped
  queuedAt: number;
  offered: boolean;
  fight: LiveFight | null;
  watching: string;
  held: boolean; // this search waited for a better opponent
  // The last online fight: who comes back soon, and what players do after a fight.
  last: null | { at: number; quick: boolean; corner: number; log: Logged };
  joinedAt: number;
  dropped: null | { at: number; doing: string }; // the connection is gone, maybe for good
  lastWon: boolean | null;
  foes: string[]; // cup opponents met
  // level: when it is not the career fighter's own (sparring, cup, prestige). waited: how long the search had run before it.
  bot: null | { mode: "career" | "spar" | "cup"; seed: number; level?: number; waited: number; cup?: number; foeStep: number; mods: Record<string, number>; startedAt: number; revives: number };
  spareRevive: boolean;
  rewardable: null | { cash: number; at: number }; // last fight's Cash, for "double it" videos
  tokens: number; // request budget, refilled over time
  tokensAt: number;
}
type Kind = "quick" | "challenge"; // a rematch keeps the kind of the fight before it
// What the room knows about a running fight. Only rated ones move skill, online records and boards.
interface Bout { kind: Kind; rated: boolean; skills: { r: number; rd: number }[]; log: Record<string, unknown> }
interface JoinOptions { token?: unknown; username?: unknown; pfp?: unknown; outfit?: unknown; pose?: unknown; avatar?: unknown; version?: unknown }

const GEAR_ORDER = ["gloves", "shorts", "wraps", "walkout", "ko", "pose"];
let nextFight = 1;
let nextGuest = 1;

// The save as its owner may see it: how matchmaking rates them stays here.
const visible = ({ mm: _mm, ...p }: Profile) => p;
// Damage was nearly even, so it could have gone either way.
function wasClose(f: FightState) {
  const [a, b] = f.f.map((x) => x.s.dmg as number);
  return f.result!.method !== "FORFEIT" && a + b > 0 && Math.min(a, b) / (a + b) >= 0.4;
}

/**
 * The fight gym. Fifty players share a lobby and fight each other in up to 25 fights at once,
 * all in this one room: nobody is ever moved to another. The server owns identity, saves, fights,
 * results and rewards; clients send wishes and button presses.
 */
export class GymRoom extends Room<{ state: GymState }> {
  state = new GymState();
  maxClients = ROOM_MAX_CLIENTS;
  seats = new Map<string, Seat>();
  fights = new Map<string, LiveFight>();
  private challenges = new Map<string, { to: string; until: number }>(); // from -> to
  private rematches = new Map<string, { with: string; until: number; kind: Kind }>();
  private bouts = new Map<string, Bout>(); // by fight id
  private backMs = 10_000; // how long players usually take from the end of a fight to the next search

  messages = {
    // --- Identity and progress ---
    identify: async (client: Client, m: JoinOptions) => {
      const s = this.seats.get(client.sessionId);
      if (s && this.spend(s, 5)) await this.identify(s, m);
    },
    // Shop, upgrades, crates, dailies... Answers { ok, reason?, ..., profile }.
    act: (client: Client, action: unknown) => this.change(client, (p, now) => act(p, action, now)),

    // --- Bot fights: played on the client, checked here from the input log ---
    // { step }: a career fighter. { spar: true }: a bot about as good as the player. { cup: true }:
    // the next Rookie Cup opponent.
    botStart: (client: Client, m: { step?: unknown; spar?: unknown; cup?: unknown }) => {
      const s = this.seats.get(client.sessionId);
      const cup = m?.cup === true;
      if (cup && (!s?.loaded || s.fight || s.profile.cup >= CUP_FIGHTS)) return { ok: false };
      const mode = cup ? "cup" : m?.spar === true ? "spar" : "career";
      let level = !s?.loaded || mode === "career" ? undefined : cup ? s.profile.mm.cup : sparLevel(this.skill(s).r, s.profile.mm.spar);
      // In the cup the career fighter only lends the style.
      const foeStep = level === undefined ? m?.step : cup ? Math.floor(Math.random() * 20) : sparFoe(level);
      if (!s?.loaded || s.fight || !Number.isInteger(foeStep) || (foeStep as number) < 0 || (level === undefined && (foeStep as number) > s.profile.step)) return { ok: false };
      if (mode === "career") level = careerLevel(foeStep as number, s.profile.prestige);
      this.endBot(s);
      if (cup) s.queuedAt = 0; // the cup fight is the match that was searched
      this.unqueueFor(s, "bot");
      s.bot = { mode, seed: (Math.random() * 2 ** 31) | 0, foeStep: foeStep as number, level, cup: cup ? s.profile.cup + 1 : undefined, waited: s.queuedAt ? Date.now() - s.queuedAt : 0, mods: modsFor(s.profile.up), startedAt: Date.now(), revives: s.spareRevive ? 1 : 0 };
      s.spareRevive = false;
      if (cup) {
        const foe = cupFoe([...s.foes, ...[...this.seats.values()].map((o) => o.p.username)]);
        s.foes.push(foe.name);
        return { ok: true, seed: s.bot.seed, mods: s.bot.mods, revives: s.bot.revives, step: foeStep, level, foe, fight: s.bot.cup, of: CUP_FIGHTS };
      }
      return { ok: true, seed: s.bot.seed, mods: s.bot.mods, revives: s.bot.revives, ...(level !== undefined && { step: foeStep, level }) };
    },
    botEnd: async (client: Client, m: { log?: unknown }) => {
      const s = this.seats.get(client.sessionId);
      const b = s?.bot;
      if (!s || !b) return { ok: false, reason: "none" };
      this.endBot(s);
      const state = replayFight(b, m?.log);
      // Real time must have passed too, or the log was not played but computed.
      if (!state || Date.now() - b.startedAt < (state.tick / 30) * 1000 * 0.85) return { ok: false, reason: "invalid" };
      if (b.mode === "career") return this.settle(s, state, 0, "career", { foeStep: b.foeStep });
      const { winner, method } = state.result!;
      const log = logMatch({ at: new Date(), kind: b.cup ? "cup" : "spar", ...(b.cup && { fight: b.cup }), players: [{ id: s.account?.userId ?? "", r: Math.round(this.skill(s).r) }], level: b.level, winner, method, seconds: Math.round(state.tick / 30) });
      s.last = { at: Date.now(), quick: false, corner: 0, log };
      return this.settle(s, state, 0, "quick", { cup: !!b.cup, book: (p) => (b.cup ? recordCup : recordSpar)(p.mm, winner === 0, winner < 0) });
    },
    botQuit: (client: Client) => {
      const s = this.seats.get(client.sessionId);
      if (s) this.endBot(s);
    },

    // --- Finding a fight ---
    queue: (client: Client, m: { on?: unknown }) => {
      const s = this.seats.get(client.sessionId);
      if (!s || s.fight) return;
      if (m?.on !== true) {
        s.queuedAt = 0;
        if (s.p.busy === "queue") s.p.busy = "";
        return;
      }
      this.endBot(s); // whoever searches again has left their bot fight, finished or not
      const now = Date.now();
      if (s.last && now - s.last.at < 60_000) {
        if (s.last.quick) this.backMs += (Math.max(1000, now - s.last.at) - this.backMs) * 0.1;
        void logAfter(s.last.log, s.last.corner, "again");
      }
      s.last = null;
      if (!s.queuedAt) {
        s.queuedAt = now; // coming back from a sparring fight keeps its place
        s.held = false;
      }
      s.offered = false;
      s.p.busy = "queue";
      this.pair();
    },
    challenge: (client: Client, m: { to?: unknown }) => {
      const s = this.seats.get(client.sessionId);
      const to = typeof m?.to === "string" ? this.seats.get(m.to) : undefined;
      if (!s || !to || to === s || s.fight || to.fight || !this.spend(s, 2)) return { ok: false, reason: "busy" };
      // Two people challenging each other simply want to fight.
      if (this.challenges.get(m.to as string)?.to === client.sessionId) return this.accept(s, m.to as string);
      this.challenges.set(client.sessionId, { to: m.to as string, until: Date.now() + CHALLENGE_SECONDS * 1000 });
      to.client.send("challenge", { from: client.sessionId, name: s.p.username, seconds: CHALLENGE_SECONDS });
      return { ok: true };
    },
    answer: (client: Client, m: { from?: unknown; yes?: unknown }) => {
      const s = this.seats.get(client.sessionId);
      const from = typeof m?.from === "string" ? m.from : "";
      const c = this.challenges.get(from);
      if (!s || c?.to !== client.sessionId) return { ok: false, reason: "gone" };
      if (m.yes === true) return this.accept(s, from);
      this.challenges.delete(from);
      this.seats.get(from)?.client.send("declined", { name: s.p.username });
      return { ok: true };
    },
    rematch: (client: Client) => {
      const s = this.seats.get(client.sessionId);
      const r = this.rematches.get(client.sessionId);
      const o = r && this.seats.get(r.with);
      if (!s || !o || s.fight || o.fight || r.until < Date.now()) return { ok: false, reason: "gone" };
      const theirs = this.rematches.get(r.with) as { with: string; until: number; kind: Kind; wants?: boolean } | undefined;
      if (theirs?.with === client.sessionId && theirs.wants) {
        this.start(s, o, r.kind);
        return { ok: true };
      }
      (r as { wants?: boolean }).wants = true;
      o.client.send("rematch", { name: s.p.username });
      return { ok: true, waiting: true };
    },

    // --- In a fight ---
    ready: (client: Client) => this.vote(client, "ready"),
    skip: (client: Client) => this.vote(client, "skip"),
    // [first input number, inputs, newest server tick seen]
    i: (client: Client, m: unknown) => {
      const f = this.seats.get(client.sessionId)?.fight;
      if (f && Array.isArray(m)) f.input(f.corner(client.sessionId), m[0], m[1], m[2]);
    },
    quit: (client: Client) => {
      const f = this.seats.get(client.sessionId)?.fight;
      f?.quit(f.corner(client.sessionId));
    },
    watch: (client: Client, m: { fight?: unknown }) => {
      const s = this.seats.get(client.sessionId);
      if (!s || s.fight) return { ok: false };
      const f = typeof m?.fight === "string" ? this.fights.get(m.fight) : undefined;
      s.watching = f ? f.id : "";
      return f ? { ok: true, ...this.introduce(f), snap: f.snap() } : { ok: false };
    },

    // --- Lobby presence ---
    pose: (client: Client, m: unknown) => {
      const s = this.seats.get(client.sessionId);
      if (!s) return;
      applyPose(s.p, m);
      if (s.p.speed > 0.6 && s.p.emote) s.p.emote = "";
    },
    setAvatar: (client: Client, m: { avatar?: unknown; outfit?: unknown }) => {
      const s = this.seats.get(client.sessionId);
      if (!s) return;
      applyAvatar(s.p, m);
      if (typeof m?.outfit === "string" && m.outfit.length <= OUTFIT_MAX_LEN) s.p.outfit = m.outfit;
    },
    emote: (client: Client, m: { id?: unknown }) => {
      const s = this.seats.get(client.sessionId);
      if (s) s.p.emote = typeof m?.id === "string" ? m.id.slice(0, EMOTE_MAX_LEN) : "";
    },

    // --- Videos (rewards are checked with Bloxity, see bloxity.ts) ---
    video: (client: Client, m: { token?: unknown; kind?: unknown }) => this.video(client, m),
  };

  onCreate() {
    this.setPatchRate(100); // lobby positions; fights have their own messages
    this.setSimulationInterval((dt) => this.tick(dt), TICK_MS);
    this.clock.setInterval(() => {
      for (const s of this.seats.values()) void this.sendBoards(s);
    }, LEADERBOARD_EVERY_MS);
    this.clock.setInterval(() => this.second(), 1000);
    bloxity.onKnobs(() => this.broadcast("knobs", bloxity.live()));
  }

  onJoin(client: Client, options?: JoinOptions) {
    const p = new PlayerState();
    applyPose(p, options?.pose);
    applyAvatar(p, options);
    this.state.players.set(client.sessionId, p);
    const s: Seat = {
      client, p, account: null, guestId: `guest-${nextGuest++}`, profile: readProfile(null, Date.now()), loaded: false, job: Promise.resolve(), epoch: 0,
      queuedAt: 0, offered: false, held: false, last: null, joinedAt: Date.now(), dropped: null, lastWon: null, foes: [], fight: null, watching: "", bot: null, spareRevive: false, rewardable: null, tokens: 30, tokensAt: Date.now(),
    };
    this.seats.set(client.sessionId, s);
    client.send("hello", { version: SHARED_VERSION, knobs: bloxity.live() });
    void this.identify(s, options ?? {});
  }

  // A dropped connection keeps its seat for a while; a deliberate leave does not.
  async onDrop(client: Client) {
    const s = this.seats.get(client.sessionId);
    if (!s) return;
    s.dropped = { at: Date.now(), doing: this.doing(s) };
    s.queuedAt = 0;
    if (s.last) s.last.quick = false; // not somebody to wait for
    if (s.p.busy === "queue") s.p.busy = "";
    if (s.fight) {
      s.fight.drop(s.fight.corner(client.sessionId), Date.now());
      this.opponent(s)?.client.send("away", { seconds: s.fight.secondsLeft(s.fight.corner(client.sessionId), Date.now()) });
    }
    try {
      await this.allowReconnection(client, RECONNECT_SECONDS);
    } catch {
      // Did not come back: onLeave cleans up.
    }
  }
  onReconnect(client: Client) {
    const s = this.seats.get(client.sessionId);
    if (!s) return;
    s.client = client;
    s.dropped = null;
    const f = s.fight;
    client.send("hello", { version: SHARED_VERSION, knobs: bloxity.live() });
    if (s.loaded) this.sendProfile(s);
    if (f) {
      const c = f.corner(client.sessionId);
      f.back(c, Date.now());
      this.opponent(s)?.client.send("away", { seconds: 0 });
      client.send("matched", { ...this.introduce(f), corner: c, late: true, ack: f.ack(c), snap: f.snap() });
    } else client.send("free", {});
  }
  onLeave(client: Client) {
    const s = this.seats.get(client.sessionId);
    if (!s) return;
    this.logLeave(s);
    if (s.fight) {
      s.fight.quit(s.fight.corner(client.sessionId));
      this.finish(s.fight);
    } else if (s.last && Date.now() - s.last.at < 60_000) void logAfter(s.last.log, s.last.corner, "left");
    this.forget(client.sessionId);
  }
  onDispose() {
    this.seats.clear();
    this.fights.clear();
  }
  // The best running streak of online wins in the room wears the crown; on a tie the holder keeps it.
  private crown() {
    const streak = (id: string) => {
      const s = this.seats.get(id);
      return s?.loaded && s.profile.onlineStreak >= CHAMPION_STREAK ? s.profile.onlineStreak : 0;
    };
    let best = this.state.champion;
    for (const id of this.seats.keys()) if (streak(id) > streak(best)) best = id;
    const n = streak(best);
    this.state.champion = n ? best : "";
    this.state.champStreak = n;
  }
  private bounty() {
    return Math.min(BOUNTY.most, this.state.champStreak * BOUNTY.perWin);
  }
  private doing(s: Seat) {
    return s.fight ? "fight" : s.bot ? (s.bot.cup ? "cup" : "bot") : s.queuedAt ? "search" : "menu";
  }
  // Where new players give up.
  private logLeave(s: Seat) {
    const { profile: p } = s;
    if (!s.loaded || (p.cup >= CUP_FIGHTS && p.fights > NEW_PLAYER_FIGHTS)) return;
    const { at, doing } = s.dropped ?? { at: Date.now(), doing: this.doing(s) };
    void logMatch({ at: new Date(at), kind: "leave", id: s.account?.userId ?? "", fights: p.fights, cup: p.cup, minutes: Math.round((at - s.joinedAt) / 6000) / 10, doing, lastWon: s.lastWon });
  }
  private forget(id: string) {
    this.seats.delete(id);
    this.state.players.delete(id);
    if (this.state.champion === id) this.crown();
    this.challenges.delete(id);
    this.rematches.delete(id);
  }

  // --- Identity -----------------------------------------------------------------------------
  private async identify(s: Seat, m: JoinOptions) {
    const epoch = ++s.epoch;
    s.loaded = false;
    let account: Account | null = null;
    try {
      account = await verifyToken(m?.token);
    } catch (err) {
      console.warn("[GymRoom] could not verify a token", err);
      s.client.send("trouble", { what: "login" });
    }
    if (s.epoch !== epoch || !this.seats.has(s.client.sessionId)) return;
    const wasGuest = !s.account;
    const guestProfile = s.profile;
    s.account = account;
    // Only a verified account has an id; a guest's name is just a label.
    s.p.userId = account?.userId ?? "";
    s.p.username = account?.name || cleanName(m?.username) || `Guest ${s.guestId.slice(6)}`;
    s.p.pfp = account?.pfp || cleanPfp(m?.pfp);
    s.p.outfit = account?.outfit || (typeof m?.outfit === "string" ? m.outfit.slice(0, OUTFIT_MAX_LEN) : "");
    if (account) await this.evictOthers(s, account.userId);
    if (s.epoch !== epoch || !this.seats.has(s.client.sessionId)) return;
    let loaded: { profile: Profile; isNew: boolean };
    try {
      loaded = await loadProfile(account?.userId ?? "", account?.carriedFrom);
    } catch (err) {
      // The save exists but cannot be read now: play on, but pay and write nothing.
      console.warn("[GymRoom] load failed", err);
      s.client.send("trouble", { what: "save" });
      return;
    }
    if (s.epoch !== epoch || !this.seats.has(s.client.sessionId)) return;
    // A guest who signs in to a brand-new account keeps what they earned this session.
    s.profile = account && loaded.isNew && wasGuest && guestProfile.fights > 0 ? { ...guestProfile, rev: 0 } : loaded.profile;
    s.loaded = true;
    this.show(s);
    this.sendProfile(s);
    void this.sendBoards(s);
    if (account) void bloxity.ownedRibbons(account.userId).then((r) => r && s.epoch === epoch && (s.profile.ribbons = [...new Set([...s.profile.ribbons, ...r])]));
  }
  // One account, one live session in this room.
  private async evictOthers(s: Seat, userId: string) {
    const jobs: Promise<unknown>[] = [];
    for (const [id, o] of this.seats) {
      if (o === s || o.account?.userId !== userId) continue;
      if (o.fight) {
        o.fight.quit(o.fight.corner(id));
        this.finish(o.fight);
      }
      // What it was doing is still booked (a fight left this way is lost), then its save is read.
      jobs.push(o.job.finally(() => o.epoch++));
      this.forget(id);
      try {
        o.client.send("replaced", {});
        o.client.leave();
      } catch {
        // Already gone.
      }
    }
    await Promise.all(jobs);
  }
  private show(s: Seat) {
    s.p.level = levelOf(s.profile.xp).level;
    s.p.wins = s.profile.wins;
    s.p.losses = s.profile.losses;
    s.p.rank = s.profile.seasonFights ? s.profile.rp + 1 : 0;
    s.p.title = s.profile.title;
    s.p.gear = GEAR_ORDER.map((k) => s.profile.gear[k]).join(",");
    this.crown();
  }
  private sendProfile(s: Seat) {
    s.client.send("profile", { profile: visible(s.profile), saved: !!s.account });
  }
  private async sendBoards(s: Seat) {
    const [boards, ranks] = await Promise.all([topBoards(), ranksOf(s.account?.userId ?? "")]);
    if (this.seats.has(s.client.sessionId)) s.client.send("leaderboard", { boards, ranks });
  }

  // Refuses floods: every request costs something, and the budget refills slowly.
  private spend(s: Seat, cost = 1) {
    const now = Date.now();
    s.tokens = Math.min(30, s.tokens + ((now - s.tokensAt) / 1000) * 6);
    s.tokensAt = now;
    if (s.tokens < cost) return false;
    s.tokens -= cost;
    return true;
  }

  // The only way a profile changes: on a copy, saved first, then adopted. Changes queue up, so two
  // quick clicks can never both spend the same Cash.
  private change<T extends { ok: boolean }>(client: Client, fn: (p: Profile, now: number) => T): Promise<T | { ok: false; reason: string }> {
    const s = this.seats.get(client.sessionId);
    if (!s?.loaded) return Promise.resolve({ ok: false, reason: "loading" });
    if (!this.spend(s)) return Promise.resolve({ ok: false, reason: "slow" });
    return this.apply(s, fn);
  }
  private apply<T extends { ok: boolean }>(s: Seat, fn: (p: Profile, now: number) => T): Promise<T | { ok: false; reason: string }> {
    const epoch = s.epoch;
    const run = s.job.then(async () => {
      if (s.epoch !== epoch || !s.loaded) return { ok: false as const, reason: "loading" };
      const draft: Profile = structuredClone(s.profile);
      const res = fn(draft, Date.now());
      if (!res.ok) return res;
      if (!(await saveProfile(s.account?.userId ?? "", s.p.username, draft))) {
        // Another server saved this account meanwhile (or the database is down): take its copy.
        try {
          const fresh = await loadProfile(s.account!.userId);
          if (s.epoch === epoch) s.profile = fresh.profile;
          this.sendProfile(s);
        } catch {
          // Keep the copy we have; nothing was spent or paid.
        }
        return { ok: false as const, reason: "save" };
      }
      if (s.epoch !== epoch) return res;
      s.profile = draft;
      this.show(s);
      this.sendProfile(s);
      return res;
    });
    s.job = run.catch(() => {});
    return run;
  }

  // Pays a finished fight.
  private async settle(s: Seat, state: FightState, me: number, mode: "career" | "online" | "quick", { foeStep = -1, book, ...more }: { foeStep?: number; share?: number; cup?: boolean; rank?: { target: number } | null; underdog?: boolean; bounty?: number; book?: (p: Profile) => void } = {}): Promise<unknown> {
    let settled: Settled | null = null;
    let ribbons: string[] = [];
    const save = () => this.apply(s, (p, now) => {
      settled = settleFight(p, state, me, { mode, foeStep, now, ...more, mult: bloxity.multipliers() });
      book?.(p);
      ribbons = ribbonsFor(p, state, me, settled);
      p.ribbons.push(...ribbons);
      return { ok: true };
    });
    let res = await save();
    if (!res.ok && (res as { reason: string }).reason === "save") res = await save(); // once more on the fresh copy
    if (!res.ok || !settled) return res;
    const done = settled as Settled;
    s.lastWon = done.won;
    s.rewardable = done.cash > 0 ? { cash: done.cash, at: Date.now() } : null;
    if (s.account) {
      if (ribbons.length) void bloxity.awardRibbons(s.account.userId, ribbons);
      if (mode === "online") void bloxity.reportFight(s.account.userId, s.profile, done, state);
    }
    return { ok: true, res: done, ribbons, profile: visible(s.profile) };
  }

  // --- Matchmaking inside the room --------------------------------------------------------------
  private unqueueFor(s: Seat, busy: string) {
    if (s.queuedAt) return; // still looking while fighting a bot
    s.p.busy = busy;
  }
  private endBot(s: Seat) {
    if (s.bot && s.queuedAt) s.queuedAt = Date.now() - s.bot.waited; // sparring is not waiting
    s.bot = null;
    if (s.p.busy === "bot") s.p.busy = "";
  }
  // Who somebody is to matchmaking, whatever connection they are on.
  private who(s: Seat) {
    return s.account?.userId || s.guestId;
  }
  private skill(s: Seat) {
    return skillOf(s.profile.mm, s.profile.step, Date.now());
  }
  private pair() {
    const now = Date.now();
    const seek = (s: Seat, waited: number): Seeker & { s: Seat } => ({ s, who: this.who(s), r: this.skill(s).r, mm: s.profile.mm, waited });
    const waiting = [...this.seats.values()].filter((s) => s.queuedAt && !s.fight && !s.bot && s.loaded).map((s) => seek(s, now - s.queuedAt));
    if (waiting.length < 2) return;
    const returning: Returning[] = [];
    for (const s of this.seats.values()) {
      const eta = this.backIn(s, now);
      if (eta !== null) returning.push({ ...seek(s, 0), eta });
    }
    const held = new Set<string>();
    for (const { a, b, gap, cost } of choosePairs(waiting, returning, now, held)) this.start(a.s, b.s, "quick", { gap: Math.round(gap), cost: Math.round(cost) });
    for (const w of waiting) if (held.has(w.who)) w.s.held = true;
  }
  // Milliseconds until this player probably searches again, or null when nobody can tell.
  private backIn(s: Seat, now: number): number | null {
    if (!s.loaded || s.queuedAt || s.bot) return null;
    if (s.fight) {
      const f = s.fight;
      if (this.bouts.get(f.id)?.kind !== "quick" || !f.started || f.away[0] || f.away[1]) return null;
      const last = f.state.round >= RULES.rounds && f.state.clock <= 10 * 30;
      return last ? (f.state.clock / 30) * 1000 + this.backMs : null;
    }
    if (!s.last?.quick) return null;
    const eta = this.backMs - (now - s.last.at);
    return eta > -5000 ? Math.max(500, eta) : null;
  }
  private accept(s: Seat, from: string) {
    this.challenges.delete(from);
    const o = this.seats.get(from);
    if (!o || o.fight || s.fight || !o.loaded || !s.loaded) return { ok: false, reason: "gone" };
    this.start(o, s, "challenge");
    return { ok: true };
  }
  private start(a: Seat, b: Seat, kind: Kind, quality: Record<string, number> = {}) {
    const id = `f${nextFight++}`;
    const now = Date.now();
    const skills = [this.skill(a), this.skill(b)];
    const met = Math.max(metToday(a.profile.mm, this.who(b), now), metToday(b.profile.mm, this.who(a), now));
    const rival = (s: Seat, o: Seat) => rivalOf(s.profile.mm, this.who(o));
    this.bouts.set(id, {
      kind, skills, rated: kind === "quick" && met < FULL_PAY_FIGHTS,
      log: {
        ...quality, met, rival: !!(rival(a, b) || rival(b, a)),
        players: [a, b].map((s, i) => ({ id: s.account?.userId ?? "", r: Math.round(skills[i].r), rd: Math.round(skills[i].rd), n: s.profile.mm.n, run: s.profile.mm.run, waited: s.queuedAt ? now - s.queuedAt : 0, held: s.held })),
      },
    });
    const f = new LiveFight(id, [a.client.sessionId, b.client.sessionId], [modsFor(a.profile.up, true), modsFor(b.profile.up, true)], Date.now());
    this.fights.set(id, f);
    for (const s of [a, b]) {
      s.fight = f;
      s.queuedAt = 0;
      s.held = false;
      s.last = null;
      s.bot = null;
      s.watching = "";
      s.p.busy = id;
      s.p.emote = "";
      this.challenges.delete(s.client.sessionId);
    }
    this.state.fights.set(id, new FightInfo());
    const info = this.state.fights.get(id)!;
    info.a = a.client.sessionId;
    info.b = b.client.sessionId;
    const intro = this.introduce(f);
    const versus = (s: Seat, o: Seat) => {
      const v = rival(s, o);
      const cup = this.bouts.get(id)!.rated && s.profile.cup < CUP_FIGHTS ? { cup: { fight: s.profile.cup + 1, of: CUP_FIGHTS } } : {};
      // Both see that a streak is on the line.
      const crowned = [a, b].findIndex((x) => x.client.sessionId === this.state.champion);
      const champ = this.bouts.get(id)!.rated && crowned >= 0 ? { champion: { corner: crowned, streak: this.state.champStreak, bounty: this.bounty() } } : {};
      return { ...cup, ...champ, ...(v && { rival: { wins: v.wins, losses: v.losses } }) };
    };
    a.client.send("matched", { ...intro, corner: 0, ...versus(a, b) });
    b.client.send("matched", { ...intro, corner: 1, ...versus(b, a) });
  }
  private introduce(f: LiveFight) {
    return { fight: f.id, seats: f.seats, mods: f.state.f.map((x) => x.mods), started: f.started };
  }
  private opponent(s: Seat) {
    const f = s.fight;
    return f ? this.seats.get(f.seats[1 - f.corner(s.client.sessionId)]) : undefined;
  }
  private vote(client: Client, what: "ready" | "skip") {
    const s = this.seats.get(client.sessionId);
    const f = s?.fight;
    if (!s || !f || f.started) return;
    f[what][f.corner(client.sessionId)] = true;
    if (what === "skip" && f.skip[0] && f.skip[1]) for (const id of f.seats) this.seats.get(id)?.client.send("skipped", {});
    else if (what === "skip") this.opponent(s)?.client.send("wantsSkip", { name: s.p.username });
  }

  // --- Time --------------------------------------------------------------------------------------
  private tick(dt: number) {
    const now = Date.now();
    for (const f of this.fights.values()) {
      const snap = f.update(dt, now);
      if (snap) {
        // Only the two fighters and whoever is watching get a fight in detail.
        for (const s of this.seats.values()) if (s.fight === f || s.watching === f.id) s.client.send("snap", snap);
      }
      if (f.over) this.finish(f);
    }
  }
  private second() {
    const now = Date.now();
    for (const f of this.fights.values()) {
      const info = this.state.fights.get(f.id);
      if (!info) continue;
      info.round = f.state.round;
      info.clock = Math.ceil(f.state.clock / 30);
      info.hpA = Math.round(Math.min(...f.state.f[0].hp));
      info.hpB = Math.round(Math.min(...f.state.f[1].hp));
      for (const c of [0, 1]) if (f.away[c]) this.seats.get(f.seats[1 - c])?.client.send("away", { seconds: f.secondsLeft(c, now) });
    }
    for (const [from, c] of this.challenges) if (c.until < now) this.challenges.delete(from);
    this.pair(); // real players first
    for (const s of this.seats.values()) {
      if (s.queuedAt && !s.offered && s.loaded && !s.fight && !s.bot && s.profile.cup < CUP_FIGHTS && now - s.queuedAt >= CUP_SEARCH_SECONDS * 1000) {
        s.offered = true;
        s.client.send("cup", {});
      }
      if (s.queuedAt && !s.offered && !s.fight && !s.bot && now - s.queuedAt > QUEUE_BOT_SECONDS * 1000) {
        s.offered = true;
        s.client.send("offerBot", {});
      }
    }
  }
  private finish(f: LiveFight) {
    if (!this.fights.delete(f.id)) return;
    this.state.fights.delete(f.id);
    const now = Date.now();
    const until = now + 60_000;
    const bout = this.bouts.get(f.id)!;
    this.bouts.delete(f.id);
    const { winner, method, total } = f.state.result!;
    const close = wasClose(f.state);
    const log = logMatch({ at: new Date(now), kind: bout.kind, rated: bout.rated, ...bout.log, winner, method, round: f.state.round, seconds: Math.round(total / 30), damage: f.state.f.map((x) => Math.round(x.s.dmg)), close });
    // Read before anything is booked: both sides are judged by who they were in this fight.
    const both = f.seats.map((id) => this.seats.get(id));
    const loser = winner < 0 ? "" : f.seats[1 - winner];
    const bounty = bout.rated && loser && loser === this.state.champion ? this.bounty() : 0;
    if (bounty) this.broadcast("dethroned", { name: both[1 - winner]?.p.username ?? "", by: both[winner]?.p.username ?? "", streak: this.state.champStreak, bounty });
    f.seats.forEach((id, me) => {
      const s = this.seats.get(id);
      if (!s || s.fight !== f) return;
      s.fight = null;
      if (s.p.busy === f.id) s.p.busy = "";
      if (!f.forfeited) this.rematches.set(id, { with: f.seats[1 - me], until, kind: bout.kind });
      else this.rematches.delete(id);
      // The final state goes out at once; the reward follows when it is safely stored.
      s.client.send("over", { fight: f.id, state: f.state });
      s.last = { at: now, quick: bout.kind === "quick", corner: me, log };
      const o = both[1 - me];
      const who = o ? this.who(o) : "";
      let rivals = false;
      void this.settle(s, f.state, me, bout.rated ? "online" : "quick", {
        cup: bout.rated,
        rank: bout.rated ? { target: rankTarget(bout.skills[me].r) } : null,
        underdog: bout.rated && bout.skills[1 - me].r - bout.skills[me].r >= UNDERDOG_GAP,
        bounty: winner === me ? bounty : 0,
        share: payShare(metToday(s.profile.mm, who, now)),
        book: (p) => {
          if (who) rivals = record(p.mm, { who, foe: bout.skills[1 - me], score: winner === me ? 1 : winner < 0 ? 0.5 : 0, quit: method === "FORFEIT", close, rated: bout.rated, careerStep: p.step, now });
        },
      }).then((r: any) => this.seats.has(id) && s.client.send("reward", rivals ? { ...r, rival: o!.p.username } : r));
    });
    for (const s of this.seats.values()) {
      if (s.watching !== f.id) continue;
      s.watching = "";
      s.client.send("over", { fight: f.id, state: f.state });
    }
  }

  // --- Videos ---------------------------------------------------------------------------------------
  private async video(client: Client, m: { token?: unknown }) {
    const s = this.seats.get(client.sessionId);
    if (!s?.loaded || !this.spend(s, 3)) return { ok: false, reason: "loading" };
    const checked = await bloxity.verifyReward(m?.token);
    // The token itself says who watched and what for; what the client claims is ignored.
    if (!checked || (s.account && checked.userId !== s.account.userId)) return { ok: false, reason: "denied" };
    const { placement } = checked;
    if (placement === "revive") {
      // The fight is gone already: the watched video counts for the next one.
      if (!s.bot || s.bot.revives) {
        s.spareRevive = true;
        return { ok: false, reason: "later" };
      }
      s.bot.revives = 1;
      return { ok: true, revive: true };
    }
    if (placement === "double-cash") {
      const r = s.rewardable;
      if (!r || Date.now() - r.at > 10 * 60_000) return { ok: false, reason: "none" };
      s.rewardable = null;
      const res = await this.apply(s, (p, now) => ({ ok: true, got: give(p, { cash: r.cash }, now) }));
      if (!res.ok) s.rewardable = r;
      return res;
    }
    if (placement === "extra-spin") {
      return this.apply(s, (p, now) => {
        const day = Math.floor(now / 86_400_000);
        if (p.videos.spinDay === day) return { ok: false, reason: "none" };
        p.videos.spinDay = day;
        p.spins++;
        return { ok: true, spin: true };
      });
    }
    const it = bloxity.videoItem(placement);
    if (!it) return { ok: false, reason: "unknown" };
    return this.apply(s, (p, now) => {
      const n = (p.videos[it.id] ?? 0) + 1;
      if (it.kind === "permanent" && it.give.item && p.owned.includes(it.give.item)) return { ok: false, reason: "owned" };
      if (n < it.videos) {
        p.videos[it.id] = n;
        return { ok: true, id: it.id, progress: n };
      }
      p.videos[it.id] = 0;
      return { ok: true, id: it.id, done: true, got: give(p, it.give, now) };
    });
  }
}
