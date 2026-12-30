// Computer fighters. A bot sees the same state a player sees (late, by its reaction time), and
// answers with the same inputs under the same rules: it gets no hidden damage or health.
// Same restrictions as sim.js: deterministic, no trigonometry, no Math.random.
import { BODY_KICK, CROSS, DODGE, HEAD, HEAD_KICK, JAB, LEG_KICK, MOVES, RAGE, RULES } from './moves.js'
import { ATTACK, BLOCK, DODGING, DOWN, HURT, IDLE, packInput } from './sim.js'

const { sqrt, floor } = Math

// Habits a player can learn to read: a bot plants its feet before it attacks and stands open for a
// moment after a combo. Both get shorter with its level. Power strikes glow for everybody.
const POWER = 20 // added to a strike in a plan: hold it

// range: preferred distance; aggression 0..1; block / counter 0..1; combos: weighted by order.
export const STYLES = {
  pressure: { name: 'Pressure fighter', range: 1.6, aggression: 0.85, block: 0.45, counter: 0.3, circle: 0.35, combos: [[JAB, CROSS], [JAB, JAB, CROSS], [CROSS, BODY_KICK], [JAB, CROSS, LEG_KICK], [JAB]] },
  counter: { name: 'Counter-puncher', range: 2, aggression: 0.35, block: 0.7, counter: 0.9, circle: 0.7, combos: [[JAB], [CROSS], [JAB, CROSS], [CROSS, HEAD_KICK]] },
  kicker: { name: 'Kicker', range: 1.8, aggression: 0.8, block: 0.75, counter: 0.7, circle: 0.55, combos: [[LEG_KICK, CROSS, HEAD_KICK], [JAB, CROSS, HEAD_KICK], [LEG_KICK, BODY_KICK], [JAB, BODY_KICK], [HEAD_KICK]] },
  defender: { name: 'Defender', range: 1.95, aggression: 0.5, block: 0.8, counter: 0.9, circle: 0.6, combos: [[JAB, CROSS], [JAB, CROSS, BODY_KICK], [LEG_KICK, CROSS], [JAB, CROSS, HEAD_KICK], [JAB]] },
}

// level 0 (first opponent) .. 1 (champion of the last class)
export function createBot({ style = 'pressure', level = 0.3, seed = 7 } = {}) {
  return {
    style, level, seed: seed | 0,
    react: floor(13 - 9 * level + 0.5), // ticks before it answers what it sees
    plan: [], planT: 0, wait: 30,
    guard: 0, guardT: 0, seen: -1,
    warned: -1, // the power strike already answered
    tell: 0, open: 0, hold: 0, blocked: 0, // planted, open, holding a power strike, guard seen lately
    circle: 1, circleT: 0, feint: 0, tap: 0,
  }
}

function random(b) {
  b.seed = (b.seed + 0x6d2b79f5) | 0
  let t = Math.imul(b.seed ^ (b.seed >>> 15), 1 | b.seed)
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296
}

export function think(b, s, me) {
  const f = s.f[me]
  const o = s.f[1 - me]
  const S = STYLES[b.style]
  if (s.phase === 'count') {
    if (f.st === DOWN) {
      // Taps like a tired human; better fighters recover faster.
      b.tap -= 1
      if (b.tap <= 0) {
        b.tap = 7 - floor(3 * b.level) + floor(random(b) * 4)
        return packInput(0, 0, 0, JAB)
      }
      return packInput(0, 0)
    }
    return walk(f, o, -0.6, 0) // give the downed fighter room
  }
  if (s.phase !== 'fight') return packInput(0, 0)

  const dx = o.x - f.x
  const dz = o.z - f.z
  const d = sqrt(dx * dx + dz * dz)
  const tired = f.sta < 28
  b.blocked = o.st === BLOCK ? (b.blocked < 60 ? b.blocked + 1 : 60) : b.blocked > 0 ? b.blocked - 0.5 : 0
  if (b.hold > 0) {
    b.hold = f.st === ATTACK ? b.hold - 1 : 0
    return packInput(0, 0, 0, 0, 1)
  }

  // --- Defence: answer a strike it has had time to see, or guess when under fire ---
  if (o.st === ATTACK && b.seen !== o.atk && o.t >= b.react - 6 * b.level && d < MOVES[o.move].range + 0.35) {
    b.seen = o.atk
    const m = MOVES[o.move]
    // Quick feet instead of a guard: the better the fighter, the more often.
    if (random(b) < b.level * (0.1 + 0.22 * S.circle) && f.sta > 40 && f.dodgeT === 0 && !b.plan.length) {
      const side = random(b) < 0.5 ? -1 : 1
      return packInput((-dz / d) * side, (dx / d) * side, 0, DODGE)
    }
    if (random(b) < S.block * (0.35 + 0.6 * b.level) && !b.plan.length) {
      const right = m.zone === HEAD ? 1 : 2
      b.guard = random(b) < 0.2 - 0.17 * b.level ? 3 - right : right // sometimes the wrong guard
      b.guardT = 7 + floor(random(b) * 8)
    }
  }
  if (f.st === HURT && b.guardT <= 0 && random(b) < 0.05 + 0.1 * S.block * b.level) {
    b.guard = random(b) < 0.7 ? 1 : 2
    b.guardT = 10 + floor(random(b) * 12)
    b.plan = []
  }

  // A strike being held is slow: jab first, or get out of the way.
  if (o.st === ATTACK && o.charge > 0 && b.warned !== o.atk && o.charge >= 2 + floor(9 * (1 - b.level)) && f.st !== HURT && d < 2.4) {
    b.warned = o.atk
    if (random(b) < 0.3 + 0.65 * b.level) {
      b.plan = []
      b.tell = b.open = b.guardT = 0
      if (d < 1.9 && random(b) < 0.65) {
        b.plan = b.level > 0.35 ? [CROSS] : []
        b.planT = 6
        return packInput(0, 0, 0, JAB)
      }
      const side = random(b) < 0.5 ? -1 : 1
      return packInput((-dz / d) * side, (dx / d) * side, 0, DODGE)
    }
  }
  // --- Offence ---
  if (f.rage >= RULES.rageMax && d < 1.9 && f.st !== HURT && random(b) < (o.st === HURT ? 0.25 : 0.02)) {
    b.plan = []
    return packInput(0, 0, 0, RAGE)
  }
  if (b.tell > 0) {
    if (f.st === HURT) b.tell = 0
    else if (--b.tell > 0) return packInput(0, 0)
  }
  if (b.plan.length) {
    if (--b.planT <= 0) {
      const power = b.plan[0] > POWER
      const next = b.plan.shift() - (power ? POWER : 0)
      b.planT = MOVES[next].windup + MOVES[next].active + 1
      if (power) b.hold = MOVES[next].windup + RULES.chargeMin + 2 + floor(random(b) * 5)
      if (!b.plan.length) b.open = MOVES[next].windup + MOVES[next].active + 4 + floor(20 * (1 - b.level) * (1 - b.level))
      if (!b.plan.length) b.wait = floor((10 + random(b) * 50) * (1.5 - S.aggression) * (1.35 - 0.6 * b.level)) + (tired ? 35 : 0)
      return packInput(0, 0, 0, next, power ? 1 : 0)
    }
  } else if (b.open > 0 && f.st !== HURT && b.guardT <= 0) {
    b.open--
    return packInput(0, 0)
  } else if (b.guardT > 0) {
    b.guardT--
    // A good fighter drops the guard to punish a strike that has already failed.
    if (o.st === ATTACK && o.hit === 2 && random(b) < S.counter * b.level * 0.5) b.guardT = 0
    else return walk(f, o, tired ? -0.5 : 0, 0, b.guard)
  } else {
    b.wait--
    if (f.slip > 0 && d < 2 && f.st !== DODGING && random(b) < 0.15 + 0.5 * b.level) {
      b.plan = [CROSS]
      b.planT = 0
      return packInput(0, 0)
    }
    const open = (o.st === ATTACK && o.hit === 2) || (o.st === HURT && o.dur - o.t > 5)
    if (open && d < 1.74 && random(b) < S.counter * (0.08 + 0.35 * b.level)) {
      b.plan = b.level > 0.5 && random(b) < 0.4 ? [CROSS, JAB, CROSS] : [CROSS]
      b.planT = 0
      return packInput(0, 0)
    }
    if (b.wait <= 0 && !tired) {
      // Weaker bots misjudge the distance more often.
      const reach = 1.66 + (random(b) < 0.25 * (1 - b.level) ? 0.35 : 0)
      if (d < reach) {
        const combo = S.combos[floor(random(b) * S.combos.length)]
        b.plan = combo.slice(0, random(b) < 0.45 + 0.5 * b.level ? combo.length : 1)
        // Somebody who hides behind their guard gets a power strike; now and then others do too.
        if (random(b) < 0.07 + b.blocked / 90) b.plan = [POWER + (random(b) < 0.6 ? CROSS : BODY_KICK)]
        b.planT = 0
        b.tell = 2 + floor(9 * (1 - b.level) * (1 - b.level))
        return packInput(0, 0)
      }
    }
  }

  // --- Footwork: circle, hold the preferred range, step in to strike, feint ---
  if (--b.circleT <= 0) {
    b.circleT = 30 + floor(random(b) * 70)
    b.circle = random(b) < 0.5 ? -1 : 1
    if (random(b) < 0.3) b.circle = 0
    b.feint = random(b) < 0.25 + 0.2 * b.level ? 8 : 0
  }
  let want = tired ? 2.6 : b.wait <= 6 ? 1.4 : S.range
  if (b.feint > 0) {
    b.feint--
    want = b.feint > 3 ? 1.45 : 2.4
  }
  const forward = d > want + 0.12 ? 1 : d < want - 0.12 ? -0.8 : 0
  // Walking backwards into the fence is a mistake: slide along it.
  const edge = f.x * f.x + f.z * f.z > (RULES.cageRadius - 0.7) * (RULES.cageRadius - 0.7)
  return walk(f, o, edge && forward < 0 ? 0 : forward, edge ? 1 : b.circle * S.circle)
}

// forward along the line to the opponent, side around them, as a world-space input.
function walk(f, o, forward, side, block = 0) {
  const dx = o.x - f.x
  const dz = o.z - f.z
  const d = sqrt(dx * dx + dz * dz) || 1
  const nx = dx / d
  const nz = dz / d
  return packInput(nx * forward - nz * side, nz * forward + nx * side, block)
}

export { BLOCK, IDLE }
