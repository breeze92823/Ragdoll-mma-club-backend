import { schema, t, type SchemaType } from "@colyseus/schema";

// The live roster: who is in the gym. Durable progress lives in Mongo (src/db.ts).
// To sync something new about a player, add a field here and set it from a GymRoom message.
export const PlayerState = schema(
  {
    username: t.string().default(""), // client-reported Bloxity displayName/username, not validated
    signedIn: t.boolean().default(false), // has a Bloxity id: only signed-in players are saved
    pfp: t.string().default(""), // Bloxity profile picture URL ("" = none)
    // Presence (presence.ts, `pose` / `setAvatar`): what the others draw in the gym lobby.
    x: t.float32().default(0), // feet position, m
    y: t.float32().default(0),
    z: t.float32().default(0),
    yaw: t.float32().default(0), // heading, rad
    speed: t.float32().default(0), // m/s, for the walk cycle and dead reckoning
    avatar: t.string().default(""), // Bloxity look JSON { equipped, proportions, skin }, "" = default
  },
  "PlayerState",
);
export type PlayerState = SchemaType<typeof PlayerState>;

export const GymState = schema(
  {
    players: t.map(PlayerState), // keyed by sessionId
  },
  "GymState",
);
export type GymState = SchemaType<typeof GymState>;
