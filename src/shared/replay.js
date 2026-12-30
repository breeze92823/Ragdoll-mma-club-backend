// Checks a finished bot fight by playing it again from its seed and the player's input log. The
// rules are deterministic, so the result is exactly what the player saw, or the log is a lie.
import { RULES, TICK_RATE } from './moves.js'
import { cleanInput, createFight, step } from './sim.js'
import { createBot, think } from './bot.js'
import { LADDER, ladderAt } from './ladder.js'

// level: instead of the fighter's own, for sparring, the cup and prestige.
export const botFor = (stepIndex, seed, level) => {
  const foe = ladderAt(stepIndex)
  return { style: foe.style, level: level ?? foe.level, seed: (seed * 31 + 7) | 0 }
}
// Who a sparring bot looks like: one of the three career fighters closest to that level.
export const sparFoe = (level, rand = Math.random) => {
  const near = LADDER.map((f, i) => [Math.abs(f.level - level), i]).sort((a, b) => a[0] - b[0])
  return near[Math.floor(rand() * 3)][1]
}
// Longest possible fight in ticks, with room for counts, breaks and hit freezes.
export const MAX_TICKS = RULES.rounds * RULES.roundTicks + 240 * TICK_RATE

// log: [input, count, ...]. Returns the final state, or null when it is not a finished fight.
export function replayFight({ seed, foeStep, mods, revives = 0, level }, log) {
  if (!Array.isArray(log) || log.length % 2 || log.length > MAX_TICKS * 2) return null
  const s = createFight({ seed, modsA: mods, revives })
  const bot = createBot(botFor(foeStep, seed, level))
  let ticks = 0
  for (let i = 0; i < log.length; i += 2) {
    const input = cleanInput(log[i])
    const n = log[i + 1]
    if (!Number.isInteger(n) || n < 1 || (ticks += n) > MAX_TICKS) return null
    for (let k = 0; k < n; k++) step(s, input, think(bot, s, 1))
  }
  return s.phase === 'over' ? s : null
}
