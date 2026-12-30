import { API_URL, GAME_ID, NAME_MAX, PFP_MAX_LEN } from "./constants.js";

// Who a player is. The client only ever hands over its Bloxity token; Bloxity says which account it
// belongs to, and nothing else the client claims about itself is used. No token, or a refused one,
// is a guest with an id made here.
export interface Account {
  userId: string;
  name: string;
  pfp: string;
  outfit: string;
  carriedFrom: string[]; // platform guests this browser played as before signing in (CrazyGames)
}
export const cleanName = (v: unknown) => (typeof v === "string" ? v.replace(/[\u0000-\u001f\u007f<>]/g, "").trim().slice(0, NAME_MAX) : "");
export const cleanPfp = (v: unknown) => (typeof v === "string" && v.length <= PFP_MAX_LEN && /^https:\/\//i.test(v) ? v : "");
const text = (v: unknown, max = 128) => (typeof v === "string" ? v.slice(0, max) : "");

type Verifier = (token: string) => Promise<Account | null>;

async function askBloxity(token: string): Promise<Account | null> {
  const res = await fetch(`${API_URL}/v1/auth/game-token/verify`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify({ gameSlug: process.env.BLOXITY_GAME_SLUG || GAME_ID }),
    signal: AbortSignal.timeout(6000),
  });
  if (res.status >= 500) throw new Error(`verify answered ${res.status}`);
  if (!res.ok) return null;
  const data = (await res.json()) as { valid?: boolean; carriedFrom?: unknown; user?: Record<string, unknown> };
  const id = text(data?.user?._id);
  if (!data?.valid || !id) return null;
  const u = data.user!;
  return { userId: id, name: cleanName(u.displayName) || cleanName(u.username) || "Fighter", pfp: cleanPfp(u.pfp), outfit: text(u.outfitKey, 300), carriedFrom: (Array.isArray(data.carriedFrom) ? data.carriedFrom : []).map((v) => text(v)).filter(Boolean).slice(0, 5) };
}
let verifier: Verifier = askBloxity;

// The account behind a token, or null for a guest. Throws when Bloxity cannot be asked.
export async function verifyToken(token: unknown): Promise<Account | null> {
  if (typeof token !== "string" || token.length < 8 || token.length > 4096) return null;
  return verifier(token);
}
export function __setVerifierForTest(v: Verifier | null): void {
  verifier = v ?? askBloxity;
}
