// The opponents of the Rookie Cup when no real player is near: a made-up name and a generated look
// (drawn by the client, fight/cast.js). Never a real player's name, account or avatar.
export const NAMES = [
  "Breeze", "Koda", "Pepper", "Ziggy", "Marlo", "Scout", "Biscuit", "Nova", "Tango", "Waffles", "Echo", "Domino", "Rusty", "Maple", "Comet", "Jinx", "Pickle", "Sonny", "Pogo", "Olive",
  "Turbo", "Nacho", "Birdie", "Bandit", "Mochi", "Clover", "Ozzy", "Tilly", "Ranger", "Sprout", "Gizmo", "Hopper", "Kiwi", "Fudge", "Radar", "Poppy", "Socks", "Taz", "Willow", "Noodle",
];
export const LOOKS = 30;
export interface CupFoe { name: string; look: number }

// taken: names in the room and the ones this player has already met.
export function cupFoe(taken: Iterable<string>, rand = Math.random): CupFoe {
  const used = new Set([...taken].map((n) => n.toLowerCase()));
  const free = NAMES.filter((n) => !used.has(n.toLowerCase()));
  const from = free.length ? free : NAMES;
  return { name: from[Math.floor(rand() * from.length)], look: Math.floor(rand() * LOOKS) };
}
