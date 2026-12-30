// The fight itself: `step(state, inputA, inputB)` advances one tick and returns what happened.
//
// Rules of this file, because the server, the offline game, client prediction and the server's
// check of bot fights all run it and must agree to the last bit:
//  - no rendering, physics, clock or Math.random (randomness comes from state.seed)
//  - only + - * / and Math.sqrt/min/max/floor/abs. Math.sin, atan2, hypot, exp and pow may differ
//    between browsers, so directions are unit vectors and never angles.
//  - state is plain JSON data.
import { BODY, HEAD, LEGS, MOVES, RESET, REVIVE, RULES, TICK_RATE } from './moves.js'

const DT = 1 / TICK_RATE
const { min, max, sqrt } = Math

// Fighter states
export const IDLE = 0
export const ATTACK = 1
export const BLOCK = 2
export const HURT = 3 // staggered, guard broken or stunned by a perfect block
export const DOWN = 4
export const RISING = 5
export const OUT = 6

// --- Inputs ------------------------------------------------------------------------------
// One integer per tick: move x / z in -8..8 (world axes), block 0 none 1 head 2 body, press code.
export function packInput(mx, mz, block = 0, press = 0) {
  const q = (v) => max(0, min(16, Math.round(v * 8) + 8))
  return q(mx) | (q(mz) << 5) | (block << 10) | (press << 12)
}
export const NO_INPUT = packInput(0, 0)
const inMoveX = (n) => ((n & 31) - 8) / 8
const inMoveZ = (n) => (((n >> 5) & 31) - 8) / 8
export const inBlock = (n) => (n >> 10) & 3
export const inPress = (n) => (n >> 12) & 7
export const withoutPress = (n) => n & 0xfff
// Anything from the network becomes a legal input.
export function cleanInput(n) {
  if (!Number.isInteger(n) || n < 0 || n > 0x7fff) return NO_INPUT
  if ((n & 31) > 16 || ((n >> 5) & 31) > 16 || inBlock(n) === 3) return NO_INPUT
  return n
}

// --- State -------------------------------------------------------------------------------
export const NO_MODS = { jab: 1, cross: 1, kick: 1, stamina: 1, chin: 1, defence: 1 }

function newFighter(side, mods) {
  return {
    x: side * RULES.startX, z: 0,
    vx: 0, vz: 0, // walking
    kx: 0, kz: 0, // knockback
    fx: -side, fz: 0, // facing, unit vector
    st: IDLE, t: 0, dur: 0,
    move: 0, slow: 1, power: 1, hit: 0, atk: 0, // current strike; atk counts strikes started
    zone: 0, blockT: 0, sinceBlock: 99, perfectOk: 0, guard: RULES.guardMax, guardT: 0,
    hp: [100, 100, 100],
    sta: 100, staT: 0,
    buf: 0, bufT: 0,
    combo: 0, comboT: 0,
    rocked: 0, rockedOnce: 0,
    kd: 0, up: 0, safe: 0, // safe: ticks in which nothing can hurt them (after a revive)
    grace: 0, pend: null, // lag compensation, see `contact`
    mods: { ...NO_MODS, ...mods },
    s: { thrown: 0, landed: 0, dmg: 0, taken: 0, kd: 0, counters: 0, perfect: 0, blocked: 0, rocked: 0, best: 0, zones: [0, 0, 0] },
    r: { thrown: 0, landed: 0, dmg: 0, kd: 0 }, // this round, for the judges
  }
}

// phase: ready -> fight <-> count -> break -> ready ... -> over
export function createFight({ seed = 1, modsA, modsB, revives = 0, rounds = RULES.rounds } = {}) {
  return {
    tick: 0, seed: seed | 0,
    phase: 'ready', pt: RULES.readyTicks,
    round: 1, rounds, clock: RULES.roundTicks,
    down: -1, count: 0,
    revives, revived: 0,
    cards: [], // per round: three judges' [a, b]
    result: null,
    f: [newFighter(-1, modsA), newFighter(1, modsB)],
  }
}

function random(s) {
  s.seed = (s.seed + 0x6d2b79f5) | 0
  let t = Math.imul(s.seed ^ (s.seed >>> 15), 1 | s.seed)
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296
}

const setState = (f, st, dur = 0) => {
  f.st = st
  f.t = 0
  f.dur = dur
}

function toCorner(f, side) {
  f.x = side * RULES.startX
  f.z = 0
  f.vx = f.vz = f.kx = f.kz = 0
  f.fx = -side
  f.fz = 0
  f.buf = f.bufT = 0
  f.pend = null
}

// --- One tick -----------------------------------------------------------------------------
export function step(s, inA, inB) {
  const ev = []
  s.tick++
  if (s.phase === 'over') {
    if (inPress(inA) === REVIVE && canRevive(s)) revive(s, ev)
    return ev
  }
  const ins = [inA, inB]
  if (s.phase === 'ready' || s.phase === 'break') {
    if (--s.pt > 0) return ev
    if (s.phase === 'break') {
      startRound(s, s.round + 1)
      ev.push({ k: 'ready', round: s.round })
    } else {
      s.phase = 'fight'
      ev.push({ k: 'bell', round: s.round })
    }
    return ev
  }

  for (let i = 0; i < 2; i++) {
    if (inPress(ins[i]) === RESET && s.phase === 'fight') {
      const f = s.f[i]
      if (f.st !== DOWN && f.st !== OUT) {
        toCorner(f, i ? 1 : -1)
        setState(f, IDLE)
        ev.push({ k: 'reset', i })
      }
    }
  }
  for (let i = 0; i < 2; i++) control(s, i, ins[i], ev)
  for (let i = 0; i < 2; i++) strike(s, i, ev)
  move(s, ins)

  if (s.phase === 'count') countDown(s, ev)
  else if (s.phase === 'fight' && --s.clock <= 0) endRound(s, ev)
  if (s.phase === 'fight' && s.clock === 10 * TICK_RATE) ev.push({ k: 'tenSeconds' })
  return ev
}

// Timers, guard, buffered strikes.
function control(s, i, input, ev) {
  const f = s.f[i]
  f.t++
  if (f.safe > 0) f.safe--
  if (f.rocked > 0) f.rocked--
  if (f.comboT > 0 && --f.comboT === 0) f.combo = 0
  if (f.staT > 0) f.staT--
  else if (f.st !== ATTACK && f.st !== DOWN) f.sta = min(100, f.sta + RULES.staminaRegen * f.mods.stamina * (f.st === BLOCK ? 0.5 : 1) * DT)
  if (f.guardT > 0) f.guardT--
  else f.guard = min(RULES.guardMax, f.guard + 14 * DT)

  const press = inPress(input)
  if (press >= 1 && press <= 5) {
    f.buf = press
    f.bufT = RULES.buffer
  } else if (f.bufT > 0) f.bufT--

  if ((f.st === HURT || f.st === RISING) && f.t >= f.dur) setState(f, IDLE)
  if (s.phase !== 'fight') f.bufT = 0 // no strikes at a downed fighter

  if (f.st === ATTACK) {
    const m = MOVES[f.move]
    const landedAt = Math.ceil(m.windup * f.slow) + m.active
    // A strike that landed can flow straight into the next one.
    if (f.hit === 1 && f.t > landedAt && f.bufT > 0) startStrike(f, ev, i)
    else if (f.t >= landedAt + Math.ceil(m.recovery * f.slow)) setState(f, IDLE)
  }
  const want = inBlock(input)
  if (f.st === IDLE || f.st === BLOCK) {
    if (f.bufT > 0) startStrike(f, ev, i)
    else if (want) {
      if (f.st !== BLOCK) {
        f.perfectOk = f.sinceBlock >= RULES.perfectCooldown ? 1 : 0
        setState(f, BLOCK)
        f.blockT = 0
        f.zone = want
      } else if (f.zone !== want) {
        f.zone = want
        f.blockT = 0
        f.perfectOk = 0
      }
      f.blockT++
    } else if (f.st === BLOCK) setState(f, IDLE)
  }
  f.sinceBlock = f.st === BLOCK ? 0 : f.sinceBlock + 1
}

function startStrike(f, ev, i) {
  const m = MOVES[f.buf]
  const tired = f.sta < RULES.tired ? 1 - f.sta / RULES.tired : 0
  f.move = f.buf
  f.bufT = 0
  f.slow = (1 + 0.7 * tired) * (f.rocked > 0 ? 1.25 : 1)
  f.power = 1 - 0.5 * tired
  f.sta = max(0, f.sta - m.stamina)
  f.staT = RULES.staminaDelay
  f.hit = 0
  f.atk++
  f.s.thrown++
  f.r.thrown++
  setState(f, ATTACK)
  ev.push({ k: 'swing', i, m: f.move, id: f.atk })
}

// Active frames: does the strike reach, and what happens.
function strike(s, i, ev) {
  const f = s.f[i]
  const o = s.f[1 - i]
  if (f.pend) {
    // The defender's late packet may still save them.
    if (guards(o, MOVES[f.pend.m].zone) || --f.pend.left <= 0) {
      const p = f.pend
      f.pend = null
      if (s.phase === 'fight') land(s, i, p.m, p.power, p.counter, ev, p.id)
    }
    return
  }
  if (f.st !== ATTACK || f.hit || s.phase !== 'fight') return
  const m = MOVES[f.move]
  const w = Math.ceil(m.windup * f.slow)
  if (f.t < w || f.t >= w + m.active) {
    if (f.t === w + m.active) {
      f.hit = 2 // missed
      ev.push({ k: 'miss', i, m: f.move, id: f.atk })
    }
    return
  }
  const dx = o.x - f.x
  const dz = o.z - f.z
  const d = sqrt(dx * dx + dz * dz) || 1e-6
  if (d > m.range || (dx * f.fx + dz * f.fz) / d < m.arc) return
  if (o.st === DOWN || o.st === RISING || o.st === OUT || o.safe > 0) return
  f.hit = 1
  const counter = o.st === ATTACK && o.hit !== 1
  if (o.grace > 0 && !guards(o, m.zone)) f.pend = { m: f.move, power: f.power, counter, left: o.grace, id: f.atk }
  else land(s, i, f.move, f.power, counter, ev, f.atk)
}

// Head guard covers the head; body guard covers the body and softens leg kicks.
const guards = (o, zone) => o.st === BLOCK && ((zone === HEAD && o.zone === 1) || (zone !== HEAD && o.zone === 2))

function land(s, i, moveId, power, counter, ev, id) {
  const f = s.f[i]
  const o = s.f[1 - i]
  const m = MOVES[moveId]
  const zone = m.zone
  const away = 1 / (sqrt((o.x - f.x) * (o.x - f.x) + (o.z - f.z) * (o.z - f.z)) || 1)
  const nx = (o.x - f.x) * away
  const nz = (o.z - f.z) * away

  if (guards(o, zone)) {
    f.combo = 0
    o.s.blocked++
    if (o.perfectOk && o.blockT <= RULES.perfect) {
      o.s.perfect++
      o.sta = min(100, o.sta + 12)
      setState(f, HURT, RULES.perfectStun)
      f.kx = -nx * 1.6
      f.kz = -nz * 1.6
      ev.push({ k: 'perfect', i: 1 - i, m: moveId, id })
      return
    }
    o.guard -= (m.guard * power) / o.mods.defence
    o.guardT = 28
    o.kx += nx * m.knock * 0.45
    o.kz += nz * m.knock * 0.45
    const chip = m.damage * power * RULES.blockChip * (zone === LEGS ? 2.5 : 1)
    o.hp[zone] = max(1, o.hp[zone] - chip) // chip damage never finishes a fight
    if (o.guard <= 0) {
      o.guard = 60
      setState(o, HURT, RULES.guardBreakStun)
      ev.push({ k: 'guardBreak', i, m: moveId, id })
    } else ev.push({ k: 'blocked', i, m: moveId, id })
    return
  }

  f.combo++
  f.comboT = RULES.comboWindow
  f.s.best = max(f.s.best, f.combo)
  const spread = 0.94 + random(s) * 0.12
  let dmg = m.damage * power * f.mods[m.skill] * spread * (1 + RULES.comboStep * min(RULES.comboMax, f.combo - 1))
  if (counter) dmg *= RULES.counter
  if (o.rocked > 0) dmg *= 1.15
  dmg /= zone === HEAD ? o.mods.chin : 1 + (o.mods.defence - 1) * 0.5
  const before = o.hp[zone]
  o.hp[zone] = max(0, before - dmg)
  const dealt = before - o.hp[zone]
  f.s.landed++
  f.r.landed++
  f.s.dmg += dealt
  f.r.dmg += dealt
  o.s.taken += dealt
  f.s.zones[zone]++
  if (counter) f.s.counters++

  const wasRocked = o.rocked > 0
  // Long combos stagger less and less, so nobody can be locked in place.
  setState(o, HURT, max(3, m.stagger + (counter ? 4 : 0) - (f.combo - 1) * 2))
  o.combo = 0
  o.bufT = 0
  o.kx += nx * m.knock * (counter ? 1.3 : 1)
  o.kz += nz * m.knock * (counter ? 1.3 : 1)

  const e = { k: 'hit', i, m: moveId, zone, dmg: dealt, counter: counter ? 1 : 0, combo: f.combo, rocked: 0, nx, nz, id }
  ev.push(e)

  if (o.hp[HEAD] <= 0) return finish(s, i, 'KO', ev, e)
  if (o.hp[BODY] <= 0) return finish(s, i, 'TKO', ev, e)
  if (o.hp[LEGS] <= 0) {
    o.hp[LEGS] = 35
    return knockDown(s, 1 - i, ev, e)
  }
  if (zone === HEAD) {
    if (wasRocked && dealt >= RULES.downAt) return knockDown(s, 1 - i, ev, e)
    if (dealt >= RULES.rockedAt || (o.hp[HEAD] < 35 && !o.rockedOnce)) {
      if (o.hp[HEAD] < 35) o.rockedOnce = 1
      o.rocked = RULES.rockedTicks
      f.s.rocked++
      e.rocked = 1
    }
  }
}

function knockDown(s, i, ev, e) {
  const o = s.f[i]
  o.kd++
  o.up = 0
  o.rocked = 0
  s.f[1 - i].s.kd++
  s.f[1 - i].r.kd++
  setState(o, DOWN)
  s.phase = 'count'
  s.down = i
  s.count = 0
  s.pt = RULES.countTicks
  ev.push({ k: 'knockdown', i, m: e.m, zone: e.zone, nx: e.nx, nz: e.nz })
}

export const tapsNeeded = (f) => RULES.tapsBase + RULES.tapsStep * (f.kd - 1)

function countDown(s, ev) {
  const f = s.f[s.down]
  if (f.bufTap) {
    f.bufTap = 0
    f.up += 1
  }
  if (f.up >= tapsNeeded(f) && f.t >= RULES.downMin) {
    setState(f, RISING, 26)
    f.sta = max(f.sta, 45)
    f.hp[HEAD] = max(f.hp[HEAD], 14)
    s.phase = 'fight'
    ev.push({ k: 'getUp', i: s.down })
    s.down = -1
    return
  }
  if (--s.pt > 0) return
  s.pt = RULES.countTicks
  s.count++
  ev.push({ k: 'count', n: s.count })
  if (s.count >= 10) finish(s, 1 - s.down, 'KO', ev, null)
}

function move(s, ins) {
  const [a, b] = s.f
  for (let i = 0; i < 2; i++) {
    const f = s.f[i]
    const o = s.f[1 - i]
    if (s.phase === 'count' && f.st === DOWN && inPress(ins[i])) f.bufTap = 1
    let dx = o.x - f.x
    let dz = o.z - f.z
    const d = sqrt(dx * dx + dz * dz) || 1e-6
    dx /= d
    dz /= d
    if (f.st !== ATTACK && f.st !== DOWN && f.st !== OUT) {
      f.fx = dx
      f.fz = dz
    }
    let mx = inMoveX(ins[i])
    let mz = inMoveZ(ins[i])
    const len = sqrt(mx * mx + mz * mz)
    if (len > 1) {
      mx /= len
      mz /= len
    }
    let speed = mx * dx + mz * dz < -0.3 ? RULES.backpedal : RULES.walk
    speed *= 0.55 + 0.45 * (f.hp[LEGS] / 100)
    if (f.rocked > 0) speed *= 0.55
    if (f.st === BLOCK) speed *= 0.5
    else if (f.st === ATTACK) speed *= 0.3
    else if (f.st !== IDLE) speed = 0
    f.vx += (mx * speed - f.vx) * 0.4
    f.vz += (mz * speed - f.vz) * 0.4
    if (f.st === ATTACK) {
      const m = MOVES[f.move]
      const w = Math.ceil(m.windup * f.slow)
      if (f.t <= w && d > RULES.minGap + 0.05) {
        f.x += (f.fx * m.lunge) / w
        f.z += (f.fz * m.lunge) / w
      }
    }
    f.x += (f.vx + f.kx) * DT
    f.z += (f.vz + f.kz) * DT
    f.kx *= 0.82
    f.kz *= 0.82
  }
  // Keep a gap between the bodies and both inside the cage (twice: one push can undo the other).
  for (let k = 0; k < 2; k++) {
    let dx = b.x - a.x
    let dz = b.z - a.z
    const d = sqrt(dx * dx + dz * dz)
    if (d < RULES.minGap) {
      if (d < 1e-6) dx = 1
      else dx /= d
      dz = d < 1e-6 ? 0 : dz / d
      const push = (RULES.minGap - d) / 2
      a.x -= dx * push
      a.z -= dz * push
      b.x += dx * push
      b.z += dz * push
    }
    for (const f of s.f) {
      const r = sqrt(f.x * f.x + f.z * f.z)
      if (r > RULES.cageRadius) {
        f.x *= RULES.cageRadius / r
        f.z *= RULES.cageRadius / r
      }
    }
  }
}

// --- Rounds and results ---------------------------------------------------------------------
function startRound(s, round) {
  s.round = round
  s.clock = RULES.roundTicks
  s.phase = 'ready'
  s.pt = RULES.readyTicks
  s.f.forEach((f, i) => {
    toCorner(f, i ? 1 : -1)
    setState(f, IDLE)
    f.r = { thrown: 0, landed: 0, dmg: 0, kd: 0 }
  })
}

// Three judges score every round 10-9 and each weighs something different: damage, clean work
// (landed strikes and accuracy) and big moments (knockdowns). A knockdown costs a point.
function judge([a, b]) {
  const acc = (f) => (f.r.thrown ? f.r.landed / f.r.thrown : 0)
  const views = [
    (f) => f.r.dmg + f.r.kd * 12,
    (f) => f.r.landed * 4 + acc(f) * 25 + f.r.kd * 10,
    (f) => f.r.dmg * 0.6 + acc(f) * 20 + f.r.kd * 25,
  ]
  return views.map((v) => {
    const d = v(a) - v(b)
    const card = d > 1.5 ? [10, 9] : d < -1.5 ? [9, 10] : [10, 10]
    return [max(7, card[0] - b.r.kd), max(7, card[1] - a.r.kd)]
  })
}

function endRound(s, ev) {
  s.cards.push(judge(s.f))
  ev.push({ k: 'roundEnd', round: s.round })
  if (s.round < s.rounds) {
    s.phase = 'break'
    s.pt = RULES.breakTicks
    for (const f of s.f) {
      f.pend = null
      f.sta = 100
      f.guard = RULES.guardMax
      f.rocked = 0
      f.hp = f.hp.map((h) => min(100, h + (100 - h) * RULES.breakHeal))
      setState(f, IDLE)
    }
    return
  }
  let votes = 0
  for (let j = 0; j < 3; j++) {
    let d = 0
    for (const c of s.cards) d += c[j][0] - c[j][1]
    votes += d > 0 ? 1 : d < 0 ? -1 : 0
  }
  const winner = votes > 0 ? 0 : votes < 0 ? 1 : -1
  over(s, winner, winner < 0 ? 'DRAW' : 'DEC', ev)
}

function finish(s, winner, method, ev, e) {
  const loser = s.f[1 - winner]
  loser.kd += e ? 1 : 0
  setState(loser, OUT)
  if (e) ev.push({ k: 'finish', i: winner, m: e.m, zone: e.zone, dmg: e.dmg, nx: e.nx, nz: e.nz })
  over(s, winner, method, ev)
}

function over(s, winner, method, ev) {
  s.phase = 'over'
  s.down = -1
  for (const f of s.f) f.pend = null
  s.result = { winner, method, round: s.round, time: RULES.roundTicks - s.clock, total: (s.round - 1) * RULES.roundTicks + RULES.roundTicks - s.clock }
  ev.push({ k: 'over', winner, method })
}

export function forfeit(s, loser) {
  const ev = []
  if (s.phase !== 'over') {
    setState(s.f[loser], OUT)
    over(s, 1 - loser, 'FORFEIT', ev)
  }
  return ev
}

// "GET UP!": fighter 0 may rise again after a knockout loss when the fight allows it.
export const canRevive = (s) => s.phase === 'over' && s.revives > 0 && s.result.winner === 1 && (s.result.method === 'KO' || s.result.method === 'TKO')
function revive(s, ev) {
  const f = s.f[0]
  s.revives--
  s.revived++
  s.result = null
  f.hp = f.hp.map((h) => max(h, 45))
  f.sta = 100
  f.rocked = 0
  f.safe = 90
  setState(f, RISING, 26)
  s.phase = 'fight'
  s.clock = max(s.clock, 5 * TICK_RATE)
  ev.push({ k: 'getUp', i: 0, revive: 1 })
}

// --- Input logs (bot fights): run-length pairs [input, count, ...] -----------------------------
export function pushLog(log, input) {
  const n = log.length
  if (n && log[n - 2] === input) log[n - 1]++
  else log.push(input, 1)
}
