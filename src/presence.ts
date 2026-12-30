import { AVATAR_MAX_LEN, POSE_BOUNDS } from "./constants.js";
import type { PlayerState } from "./rooms/schema/GymState.js";

// Presence: what the other clients need to draw a player walking around the gym lobby. Relayed
// through the roster as sent and only bounded here: it is cosmetic and never affects a fight.

const finite = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
const clamp = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v));

// `pose` { x, y, z, yaw, speed }: feet position (m), heading (rad) and speed (m/s).
export function applyPose(p: PlayerState, msg: unknown): void {
  if (!msg || typeof msg !== "object") return;
  const m = msg as Record<string, unknown>;
  const { pos, speed } = POSE_BOUNDS;
  if (finite(m.x)) p.x = clamp(m.x, -pos, pos);
  if (finite(m.y)) p.y = clamp(m.y, -pos, pos);
  if (finite(m.z)) p.z = clamp(m.z, -pos, pos);
  if (finite(m.yaw)) p.yaw = Math.atan2(Math.sin(m.yaw), Math.cos(m.yaw));
  if (finite(m.speed)) p.speed = clamp(m.speed, 0, speed);
}

// `setAvatar` { avatar }: the Bloxity look as an opaque JSON string ("" = default), length-capped.
export function applyAvatar(p: PlayerState, msg: unknown): void {
  const a = (msg as { avatar?: unknown })?.avatar;
  if (typeof a === "string" && a.length <= AVATAR_MAX_LEN) p.avatar = a;
}
