import { readProfile, type Profile } from "./economy.js";
import { getPlayers } from "./db.js";

// Loading and storing profiles. Every write names the revision it read; if another server has saved
// this account since, nothing is written and the caller loads again, so no reward can be paid twice
// or lost to an older copy.
export async function loadProfile(userId: string, carriedFrom: string[] = []): Promise<{ profile: Profile; isNew: boolean }> {
  const players = getPlayers();
  const now = Date.now();
  if (!userId || !players) return { profile: readProfile(null, now), isNew: true };
  let doc = await players.findOne({ _id: userId });
  for (const guest of doc ? [] : carriedFrom) {
    // First sign-in after playing as a platform guest: that progress comes along, to one account
    // only, so the guest save is marked before it is copied.
    if (guest === userId) continue;
    const claimed = await players.updateOne({ _id: guest, carriedTo: { $exists: false } }, { $set: { carriedTo: userId } });
    if (!claimed.matchedCount) continue;
    const old = await players.findOne({ _id: guest });
    if (old) return { profile: { ...readProfile(old, now), rev: 0 }, isNew: false };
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
