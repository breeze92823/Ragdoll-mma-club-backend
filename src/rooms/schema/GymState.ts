import { schema, t, type SchemaType } from "@colyseus/schema";

// What everyone in the gym can see. Money and saves are private and never in here.
export const PlayerState = schema(
  {
    username: t.string().default(""),
    userId: t.string().default(""), // verified Bloxity account id ("" = guest), for chat bubbles and friends
    pfp: t.string().default(""),
    level: t.uint16().default(1),
    wins: t.uint32().default(0),
    losses: t.uint32().default(0),
    rank: t.uint16().default(0), // rank points this season + 1, 0 = not placed yet
    title: t.string().default(""), // worn title, shared/progress.js
    outfit: t.string().default(""), // Bloxity outfit key, "" = none
    avatar: t.string().default(""), // Bloxity look JSON, "" = default (fallback for the outfit)
    gear: t.string().default(""), // equipped gear ids, comma separated in slot order
    emote: t.string().default(""), // emote being played, "" = none
    busy: t.string().default(""), // "" free, "queue", "bot", or a fight id
    // Presence in the lobby.
    x: t.float32().default(0),
    y: t.float32().default(0),
    z: t.float32().default(0),
    yaw: t.float32().default(0),
    speed: t.float32().default(0),
  },
  "PlayerState",
);
export type PlayerState = SchemaType<typeof PlayerState>;

// A live fight, for the big screen and spectators.
export const FightInfo = schema(
  {
    a: t.string().default(""), // session ids, red then blue
    b: t.string().default(""),
    round: t.uint8().default(1),
    clock: t.uint8().default(60), // seconds
    hpA: t.uint8().default(100), // weakest zone, percent
    hpB: t.uint8().default(100),
  },
  "FightInfo",
);
export type FightInfo = SchemaType<typeof FightInfo>;

export const GymState = schema(
  {
    players: t.map(PlayerState), // keyed by sessionId
    fights: t.map(FightInfo), // keyed by fight id
    champion: t.string().default(""), // session id of the best running online streak here, "" = none
    champStreak: t.uint16().default(0),
  },
  "GymState",
);
export type GymState = SchemaType<typeof GymState>;
