// Checks a finished bot fight by playing it again from its seed and the player's input log. The
// rules are deterministic, so the result is exactly what the player saw, or the log is a lie.
import { RULES, TICK_RATE } from './moves.js'
import { cleanInput, createFight, step } from './sim.js'
import { createBot, think } from './bot.js'
import { ladderAt } from './ladder.js'

export const botFor = (stepIndex, seed) => {
  const foe = ladderAt(stepIndex)
  return { style: foe.style, level: foe.level, seed: (seed * 31 + 7) | 0 }
}
// Longest possible fight in ticks, with room for counts, breaks and hit freezes.
export const MAX_TICKS = RULES.rounds * RULES.roundTicks + 240 * TICK_RATE

// log: [input, count, ...]. Returns the final state, or null when it is not a finished fight.
export function replayFight({ seed, foeStep, mods, revives = 0 }, log) {
  if (!Array.isArray(log) || log.length % 2 || log.length > MAX_TICKS * 2) return null
  const s = createFight({ seed, modsA: mods, revives })
  const bot = createBot(botFor(foeStep, seed))
  let ticks = 0
  for (let i = 0; i < log.length; i += 2) {
    const input = cleanInput(log[i])
    const n = log[i + 1]
    if (!Number.isInteger(n) || n < 1 || (ticks += n) > MAX_TICKS) return null
    for (let k = 0; k < n; k++) step(s, input, think(bot, s, 1))
  }
  return s.phase === 'over' ? s : null
}
