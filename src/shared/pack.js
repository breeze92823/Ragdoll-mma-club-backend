// Fight snapshots for the network: the whole state as short integer arrays (about 200 bytes), and
// back. Thousandths of a metre are plenty: the next snapshot corrects anything smaller.
import { NO_MODS } from './sim.js'

const PHASES = ['ready', 'fight', 'count', 'break', 'over']
const MILLI = ['x', 'z', 'vx', 'vz', 'kx', 'kz', 'fx', 'fz', 'slow', 'power']
const CENTI = ['sta', 'guard', 'rage']
const WHOLE = ['st', 't', 'dur', 'move', 'hit', 'atk', 'zone', 'blockT', 'sinceBlock', 'perfectOk', 'held', 'hitAt', 'link', 'linkT', 'rest', 'chain', 'charge', 'heavy', 'dodgeT', 'slip', 'walled', 'guardT', 'staT', 'buf', 'bufT', 'buf2', 'buf2T', 'combo', 'comboT', 'rocked', 'rockedOnce', 'kd', 'up', 'safe']
const r = Math.round

export function packState(s) {
  return [
    s.tick, PHASES.indexOf(s.phase), s.pt, s.round, s.clock, s.down, s.count, s.seed, s.stop,
    ...s.f.map((f) => [...MILLI.map((k) => r(f[k] * 1000)), ...CENTI.map((k) => r(f[k] * 100)), ...WHOLE.map((k) => r(f[k])), ...f.hp.map((h) => r(h * 100))]),
  ]
}
// into: a state from createFight() with the right mods; it is updated in place and returned.
export function unpackState(a, into) {
  const s = into
  ;[s.tick, , s.pt, s.round, s.clock, s.down, s.count, s.seed, s.stop] = a
  s.phase = PHASES[a[1]]
  for (let i = 0; i < 2; i++) {
    const f = s.f[i]
    const v = a[9 + i]
    let n = 0
    for (const k of MILLI) f[k] = v[n++] / 1000
    for (const k of CENTI) f[k] = v[n++] / 100
    for (const k of WHOLE) f[k] = v[n++]
    for (let h = 0; h < 3; h++) f.hp[h] = v[n++] / 100
    f.pend = null
    f.mods ??= { ...NO_MODS }
  }
  return s
}
