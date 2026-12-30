// Players per gym: up to 8 one-on-one fights at once. The deploy workflow reads this number and
// sends it to Bloxity as `roomSize` (never `seatCap`).
export const ROOM_MAX_CLIENTS = 16;

// Longest accepted strings.
export const NAME_MAX = 64;
// Profile picture URL (Bloxity `pfp`), relayed so other players can draw it.
export const PFP_MAX_LEN = 512;
// Presence (presence.ts): the Bloxity avatar JSON relayed for the others to draw, and the pose
// bounds (|x|, |y|, |z| up to `pos` m; speed in m/s).
export const AVATAR_MAX_LEN = 3000;
export const POSE_BOUNDS = { pos: 200, speed: 50 };

// Colyseus drops the whole connection for a WebSocket message above this. The largest legitimate
// message is the join options with an avatar JSON (AVATAR_MAX_LEN).
export const MAX_PAYLOAD_BYTES = 16 * 1024;

// How long a dropped connection (WiFi blip, backgrounded tab) may reconnect with the same session.
export const RECONNECT_SECONDS = 20;

// Upper bounds for saved values, so a damaged document cannot load a bogus number.
export const CASH_MAX = 1e12;
export const XP_MAX = 1e12;
export const FIGHTS_MAX = 1e9; // wins, losses, knockouts, win streak

// Daily Reward (daily.ts): the Cash for each day of one calendar cycle.
export const DAILY_CASH = [100, 150, 200, 250, 350, 500, 1000] as const;
export const DAILY_DAYS = DAILY_CASH.length;

// Spin wheel (spin.ts): one free spin every SPIN_EVERY_MS, stored up to SPIN_CAP; a new player
// starts with SPIN_START. SPINS_MAX bounds a saved count.
export const SPIN_EVERY_MS = 15 * 60 * 1000;
export const SPIN_CAP = 5;
export const SPIN_START = 1;
export const SPINS_MAX = 1e6;
// The wedges' Cash prizes and odds (weights in %). The server rolls and pays; the client only
// animates. Placeholder amounts until the economy is balanced (Phase 7).
export const SPIN_WEDGES = [
  { id: "cash50", cash: 50, weight: 35 },
  { id: "cash100", cash: 100, weight: 30 },
  { id: "cash200", cash: 200, weight: 20 },
  { id: "cash400", cash: 400, weight: 12 },
  { id: "cash1500", cash: 1500, weight: 3 },
] as const;

// Leaderboards (leaderboard.ts): the saved doc fields ranked, rows per board and how often the
// lists are re-read and re-sent.
export const LEADERBOARD_STATS = ["wins", "knockouts", "bestStreak"] as const;
export type LeaderboardStat = (typeof LEADERBOARD_STATS)[number];
export const LEADERBOARD_SIZE = 10;
export const LEADERBOARD_EVERY_MS = 60 * 1000;

// The client's per-browser fallback id for players who are not signed in to Bloxity.
// Guests are never persisted.
export const GUEST_ID_PREFIX = "guest-";
