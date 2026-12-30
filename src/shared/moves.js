// Combat data. Pure numbers: no rendering, no physics, no clock. Shared with the server, see
// scripts/sync-shared.mjs. All times are ticks (30 per second), distances metres.
export const TICK_RATE = 30

// Press codes carried by an input (0 = nothing).
export const JAB = 1
export const CROSS = 2
export const HEAD_KICK = 3
export const BODY_KICK = 4
export const LEG_KICK = 5
export const REVIVE = 6 // only honoured when the fight state allows it (bot fights)
export const RESET = 7 // back to the corner, no healing

export const HEAD = 0
export const BODY = 1
export const LEGS = 2
export const ZONES = ['head', 'body', 'legs']

// windup / active / recovery in ticks; arc = cosine of the widest angle that still connects
// (aim locks when the strike starts, so a sidestep can beat it); lunge = metres stepped in.
export const MOVES = [
  null,
  { id: 'jab', name: 'Jab', zone: HEAD, windup: 3, active: 2, recovery: 5, range: 1.68, arc: 0.93, lunge: 0.22, damage: 2, stamina: 6, knock: 1.1, stagger: 6, guard: 8, skill: 'jab' },
  { id: 'cross', name: 'Cross', zone: HEAD, windup: 5, active: 2, recovery: 8, range: 1.74, arc: 0.976, lunge: 0.3, damage: 4.2, stamina: 11, knock: 2.4, stagger: 10, guard: 17, skill: 'cross' },
  { id: 'headKick', name: 'Head kick', zone: HEAD, windup: 10, active: 3, recovery: 14, range: 1.82, arc: 0.8, lunge: 0.32, damage: 9.5, stamina: 22, knock: 4.2, stagger: 18, guard: 36, skill: 'kick' },
  { id: 'bodyKick', name: 'Body kick', zone: BODY, windup: 7, active: 3, recovery: 10, range: 1.78, arc: 0.82, lunge: 0.26, damage: 6.3, stamina: 15, knock: 3, stagger: 12, guard: 24, skill: 'kick' },
  { id: 'legKick', name: 'Leg kick', zone: LEGS, windup: 6, active: 2, recovery: 9, range: 1.72, arc: 0.85, lunge: 0.2, damage: 4.8, stamina: 11, knock: 0.9, stagger: 8, guard: 12, skill: 'kick' },
]

export const RULES = {
  rounds: 3,
  roundTicks: 60 * TICK_RATE,
  readyTicks: 40, // "Fight!" before each bell
  breakTicks: 5 * TICK_RATE, // between rounds
  cageRadius: 4.5,
  startX: 1.9, // each fighter's distance from the centre at the bell
  minGap: 1.16, // bodies never get closer than this
  walk: 2.7, // m/s toward or around the opponent
  backpedal: 2.2,
  buffer: 5, // ticks a pressed strike is remembered (about 150 ms)
  perfect: 4, // ticks after raising the guard in which a block is perfect
  perfectCooldown: 10, // ticks the guard must have been down first, so tapping is no strategy
  perfectStun: 15,
  blockChip: 0.14, // damage that still gets through a normal block
  guardMax: 100,
  guardBreakStun: 32,
  counter: 1.5, // damage multiplier against a fighter caught mid-strike
  comboWindow: 40,
  comboStep: 0.07, // extra damage per combo hit
  comboMax: 5,
  staminaRegen: 13, // per second
  staminaDelay: 14, // ticks after a strike before it comes back
  tired: 30, // below this strikes are slower and weaker
  rockedAt: 8.2, // one head hit this hard rocks a fighter
  downAt: 5.6, // a head hit this hard floors a rocked one
  rockedTicks: 70,
  countTicks: 26, // ticks per referee count
  downMin: 40, // earliest a fighter can be back up
  tapsBase: 7, // taps to get up from the first knockdown
  tapsStep: 5, // more for each one after
  breakHeal: 0.12,
}
