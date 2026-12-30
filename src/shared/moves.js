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

// windup / active / recovery in ticks; whiff = recovery after a miss instead; arc = cosine of the
// widest angle that still connects (aim locks when the strike starts, so a sidestep can beat it);
// lunge = metres stepped in, step = the most it steps in to reach someone just too far away;
// stop = ticks both fighters freeze when it lands; solo = damage factor when it does not follow
// another landed strike.
// A strike may follow a landed one after RULES.cancel ticks, so B combos after A when
// cancel + windup(B) < stagger(A). That holds for all pairs except a head kick straight after a
// jab, leg kick or body kick: it needs a cross first.
export const MOVES = [
  null,
  { id: 'jab', name: 'Jab', zone: HEAD, windup: 3, active: 2, recovery: 5, whiff: 2, range: 1.68, arc: 0.93, lunge: 0.22, step: 0.34, damage: 1.8, stamina: 6, knock: 0.9, stagger: 10, stop: 2, guard: 8, solo: 1, skill: 'jab' },
  { id: 'cross', name: 'Cross', zone: HEAD, windup: 5, active: 2, recovery: 8, whiff: 6, range: 1.74, arc: 0.976, lunge: 0.3, step: 0.5, damage: 3.6, stamina: 11, knock: 1.9, stagger: 15, stop: 3, guard: 17, solo: 1, skill: 'cross' },
  { id: 'headKick', name: 'Head kick', zone: HEAD, windup: 12, active: 3, recovery: 16, whiff: 14, range: 1.82, arc: 0.88, lunge: 0.32, step: 0.5, damage: 7, stamina: 28, knock: 4.2, stagger: 18, stop: 4, guard: 36, solo: 0.8, skill: 'kick' },
  { id: 'bodyKick', name: 'Body kick', zone: BODY, windup: 7, active: 3, recovery: 12, whiff: 9, range: 1.78, arc: 0.82, lunge: 0.26, step: 0.5, damage: 5.6, stamina: 18, knock: 2.8, stagger: 12, stop: 3, guard: 24, solo: 0.6, skill: 'kick' },
  { id: 'legKick', name: 'Leg kick', zone: LEGS, windup: 6, active: 2, recovery: 9, whiff: 7, range: 1.72, arc: 0.85, lunge: 0.2, step: 0.4, damage: 5, stamina: 11, knock: 0.9, stagger: 11, stop: 2, guard: 12, solo: 1, skill: 'kick' },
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
  buffer: 8, // ticks a pressed strike is remembered (about 250 ms); freezes and stuns do not count
  cancel: 2, // ticks after contact when the next strike or the guard may follow
  linkWindow: 14, // ticks after contact in which a new strike still belongs to the same string
  linkMax: 3, // strikes in one string; then the attacker has to recover
  chainStun: 8, // longest stagger from the third hit in a row, which always lets the victim out
  chainEnd: 4, // and from any after that
  stopMax: 4, // ticks, the longest freeze
  stopBlock: 1,
  stopPerfect: 3,
  stopBreak: 3,
  perfect: 4, // ticks after PRESSING guard in which a block is perfect; holding never is
  perfectCooldown: 10, // ticks the button must have been up first, so tapping is no strategy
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
  rockedAt: 7.3, // one head hit this hard rocks a fighter
  downAt: 5.6, // a head hit this hard floors a rocked one
  rockedTicks: 70,
  countTicks: 26, // ticks per referee count
  downMin: 40, // earliest a fighter can be back up
  tapsBase: 7, // taps to get up from the first knockdown
  tapsStep: 5, // more for each one after
  breakHeal: 0.12,
}
