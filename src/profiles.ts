import { readProfile, type Profile } from "./economy.js";
import { getPlayers } from "./db.js";

// Loading and storing profiles. Every write names the revision it read; if another server has saved
// this account since, nothing is written and the caller loads again, so no reward can be paid twice
// or lost to an older copy.
export async function loadProfile(userId: string, carriedFrom = ""): Promise<{ profile: Profile; isNew: boolean }> {
  const players = getPlayers();
  const now = Date.now();
  if (!userId || !players) return { profile: readProfile(null, now), isNew: true };
  let doc = await players.findOne({ _id: userId });
  if (!doc && carriedFrom && carriedFrom !== userId) {
    // First sign-in after playing as a platform guest: their progress comes along.
    const old = await players.findOne({ _id: carriedFrom });
    if (old) return { profile: { ...readProfile(old, now), rev: 0 }, isNew: true };
  }
  return { profile: readProfile(doc, now), isNew: !doc };
}

export async function saveProfile(userId: string, username: string, p: Profile): Promise<boolean> {
  const players = getPlayers();
  if (!userId || !players) return true; // guests and no database: it lasts the session
  const next = { ...p, rev: p.rev + 1, username, updatedAt: new Date() };
  try {
    if (p.rev === 0) await players.insertOne({ _id: userId, ...next });
    else {
      const res = await players.updateOne({ _id: userId, rev: p.rev }, { $set: next });
      if (!res.matchedCount) return false;
    }
  } catch (err) {
    console.warn("[profiles] save failed", err);
    return false;
  }
  p.rev++;
  return true;
}
