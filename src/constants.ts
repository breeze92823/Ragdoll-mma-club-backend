// Players per gym (the Bloxity default): up to 25 one-on-one fights at once. The deploy workflow reads this number and
// sends it to Bloxity as `roomSize` (never `seatCap`).
export const ROOM_MAX_CLIENTS = 50;
// The game registered on Bloxity; hosting injects the real one.
export const GAME_ID = process.env.BLOXITY_GAME_ID || "ragdoll-mma-club";
export const API_URL = (process.env.BLOXITY_API_URL || "https://api.bloxity.io").replace(/\/$/, "");
export const REPORT_TOKEN = process.env.BLOXITY_REPORT_TOKEN || "";

// Longest accepted strings.
export const NAME_MAX = 32;
export const PFP_MAX_LEN = 512;
export const OUTFIT_MAX_LEN = 300;
export const EMOTE_MAX_LEN = 64;
// The Bloxity avatar JSON relayed for the others to draw, and the lobby pose bounds.
export const AVATAR_MAX_LEN = 3000;
export const POSE_BOUNDS = { pos: 200, speed: 50 };
// Colyseus drops the connection for a message above this. The largest legitimate one is a bot
// fight's input log.
export const MAX_PAYLOAD_BYTES = 128 * 1024;

export const TICK_MS = 1000 / 30;
export const SNAP_EVERY = 2; // ticks between snapshots; events are sent at once
export const RECONNECT_SECONDS = 20;
export const READY_SECONDS = 25; // the pre-fight show may not hold the other player longer
export const QUEUE_BOT_SECONDS = 8; // then a bot fight is offered while the search goes on
export const CUP_SEARCH_SECONDS = 3; // rookies: then a cup opponent steps in
export const NEW_PLAYER_FIGHTS = 15; // up to here it is logged when and where players leave
export const CHAMPION_STREAK = 3; // rated wins in a row that make a gym champion
export const BOUNTY = { perWin: 50, most: 500 }; // Cash for ending that streak
export const CHALLENGE_SECONDS = 15;
export const INPUT_QUEUE_MAX = 5; // ticks of input kept; more is merged
export const GRACE_MAX = 4; // ticks a late block may still count (lag compensation)

// The lobby screen's own top lists.
export const LEADERBOARD_STATS = ["wins", "knockouts", "bestStreak"] as const;
export type LeaderboardStat = (typeof LEADERBOARD_STATS)[number];
export const LEADERBOARD_SIZE = 10;
export const LEADERBOARD_EVERY_MS = 60 * 1000;
