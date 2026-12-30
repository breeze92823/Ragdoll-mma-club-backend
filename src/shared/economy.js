// Progression rules: Cash, XP, upgrades, shop, crates, fight pass, dailies, career. Pure functions
// over one plain `profile` object. The server runs them on the saved profile; without a server the
// client runs the same code on a profile that lasts until the page closes.
// Everything costs Cash. There is no premium currency anywhere.
import { LADDER, ladderAt } from './ladder.js'
import { TICK_RATE } from './moves.js'
import { BACK, DIVISIONS, FORM_KEYS, LIFE, MASTERY, PASSES, PRESTIGE, PRESTIGE_GIFT, TITLES, WEEK_GOALS, divisionOf, improve, inFirstWeek, isBack, passOf, rankAfter, seasonOf } from './progress.js'

const DAY = 86_400_000
export const utcDay = (now) => Math.floor(now / DAY)
const clampInt = (v, max, min = 0) => (Number.isFinite(v) ? Math.min(max, Math.max(min, Math.floor(v))) : min)
const CAP = 1e12

// --- Catalogue ------------------------------------------------------------------------------
export const RARITIES = {
  common: { name: 'Common', odds: 60, color: '#b9c0cc' },
  rare: { name: 'Rare', odds: 28, color: '#4a95ff' },
  epic: { name: 'Epic', odds: 10, color: '#c05cff' },
  legendary: { name: 'Legendary', odds: 2, color: '#ffb52e' },
}
const I = (slot, id, name, rarity, price, look = {}) => ({ id, slot, name, rarity, price, ...look })
export const ITEMS = [
  I('gloves', 'gl-red', 'Corner Red', 'common', 0, { gloves: '#d8141c' }),
  I('gloves', 'gl-lime', 'Lime Squeeze', 'common', 450, { gloves: '#8fd81f' }),
  I('gloves', 'gl-sky', 'Sky High', 'common', 450, { gloves: '#3db4ff' }),
  I('gloves', 'gl-plum', 'Plum Job', 'common', 520, { gloves: '#7a35b8' }),
  I('gloves', 'gl-tan', 'Old School', 'rare', 1300, { gloves: '#b0713a' }),
  I('gloves', 'gl-ice', 'Ice Cold', 'rare', 1500, { gloves: '#c4f1ff' }),
  I('gloves', 'gl-black', 'Midnight', 'rare', 1700, { gloves: '#16171c' }),
  I('gloves', 'gl-ember', 'Ember', 'epic', 4200, { gloves: '#ff5a14', glow: true }),
  I('gloves', 'gl-gold', 'Solid Gold', 'legendary', 12000, { gloves: '#ffc93c' }),
  I('gloves', 'gl-neon', 'Neon Gloves', 'legendary', 0, { gloves: '#39ff9c', glow: true, video: true }),
  I('gloves', 'gl-s1', 'Frostbite Gloves', 'epic', 0, { gloves: '#8fe3ff', glow: true, prize: 'SEASON PASS' }),
  I('gloves', 'gl-s2', 'Wildfire Gloves', 'epic', 0, { gloves: '#ff7a2a', glow: true, prize: 'SEASON PASS' }),
  I('gloves', 'gl-s3', 'Night Shift Gloves', 'epic', 0, { gloves: '#6a5cff', glow: true, prize: 'SEASON PASS' }),
  I('gloves', 'gl-viper', 'Viper Gloves', 'legendary', 0, { gloves: '#5fe03c', prize: 'MASTERY' }),
  I('gloves', 'gl-thunder', 'Thunder Gloves', 'legendary', 0, { gloves: '#ffe23c', glow: true, prize: 'MASTERY' }),
  I('gloves', 'gl-rookie', 'Rookie Cup Gloves', 'rare', 0, { gloves: '#1fc7b6', prize: 'ROOKIE CUP' }),
  I('shorts', 'sh-red', 'Corner Red', 'common', 0, { shorts: '#b30f16', trim: '#f2c14e' }),
  I('shorts', 'sh-navy', 'Navy', 'common', 400, { shorts: '#1b2f66', trim: '#dfe7ff' }),
  I('shorts', 'sh-moss', 'Moss', 'common', 400, { shorts: '#3d5b2c', trim: '#e8e2b0' }),
  I('shorts', 'sh-peach', 'Peach', 'common', 450, { shorts: '#ff9a76', trim: '#fff2e8' }),
  I('shorts', 'sh-tiger', 'Tiger', 'rare', 1400, { shorts: '#e8820f', trim: '#17130d' }),
  I('shorts', 'sh-violet', 'Violet Hour', 'rare', 1500, { shorts: '#5a2a9c', trim: '#ff9ae6' }),
  I('shorts', 'sh-carbon', 'Carbon', 'epic', 3900, { shorts: '#23262e', trim: '#ff3a30' }),
  I('shorts', 'sh-royal', 'Royal', 'epic', 4600, { shorts: '#0e2f8f', trim: '#ffd45a' }),
  I('shorts', 'sh-champ', 'Golden Champion Shorts', 'legendary', 0, { shorts: '#ffc53a', trim: '#ffffff', metal: true, video: true }),
  I('shorts', 'sh-s1', 'Frostbite Shorts', 'legendary', 0, { shorts: '#dff6ff', trim: '#2f9fe0', prize: 'SEASON PASS' }),
  I('shorts', 'sh-s2', 'Wildfire Shorts', 'legendary', 0, { shorts: '#7a1408', trim: '#ffb52e', prize: 'SEASON PASS' }),
  I('shorts', 'sh-s3', 'Night Shift Shorts', 'legendary', 0, { shorts: '#14122e', trim: '#8f7bff', prize: 'SEASON PASS' }),
  I('shorts', 'sh-ghost', 'Ghost Shorts', 'legendary', 0, { shorts: '#e8ecf5', trim: '#a9b4c9', prize: 'MASTERY' }),
  I('shorts', 'sh-forge', 'Forge Shorts', 'legendary', 0, { shorts: '#2a2320', trim: '#ff5a14', metal: true, prize: 'MASTERY' }),
  I('shorts', 'sh-rookie', 'Rookie Cup Shorts', 'epic', 0, { shorts: '#0d6f78', trim: '#ffd45a', prize: 'ROOKIE CUP' }),
  I('wraps', 'wr-white', 'Clean White', 'common', 0, { wraps: '#f4f4f0' }),
  I('wraps', 'wr-black', 'Black Tape', 'common', 250, { wraps: '#1a1b20' }),
  I('wraps', 'wr-pink', 'Bubblegum', 'common', 250, { wraps: '#ff8ac0' }),
  I('wraps', 'wr-mint', 'Mint', 'rare', 800, { wraps: '#8df0c8' }),
  I('wraps', 'wr-gold', 'Gold Leaf', 'epic', 2400, { wraps: '#e9bd4e' }),
  I('wraps', 'wr-iron', 'Iron Wraps', 'legendary', 0, { wraps: '#8b95a8', prize: 'MASTERY' }),
  I('wraps', 'wr-crown', 'Crown Wraps', 'legendary', 0, { wraps: '#ffd45a', prize: 'MASTERY' }),
  I('walkout', 'wo-none', 'Just Walk', 'common', 0, {}),
  I('walkout', 'wo-sparks', 'Spark Lane', 'common', 700, { fx: 'sparks', color: '#ffc46a' }),
  I('walkout', 'wo-smoke', 'Low Smoke', 'rare', 1600, { fx: 'smoke', color: '#cfd6e6' }),
  I('walkout', 'wo-confetti', 'Party Cannons', 'rare', 1900, { fx: 'confetti', color: '#ff6ad5' }),
  I('walkout', 'wo-fire', 'Fire Lane', 'epic', 5200, { fx: 'fire', color: '#ff6a1f' }),
  I('ko', 'ko-classic', 'Classic', 'common', 0, { color: '#ffe2a8' }),
  I('ko', 'ko-cash', 'Cash Out', 'common', 800, { fx: 'cash', color: '#6bff8f' }),
  I('ko', 'ko-stars', 'Seeing Stars', 'rare', 1800, { fx: 'stars', color: '#ffe94a' }),
  I('ko', 'ko-confetti', 'Party Time', 'rare', 1900, { fx: 'confetti', color: '#ff6ad5' }),
  I('ko', 'ko-shock', 'Shockwave', 'epic', 5000, { fx: 'shock', color: '#6ad6ff' }),
  I('ko', 'ko-inferno', 'Inferno', 'legendary', 13000, { fx: 'fire', color: '#ff5a14' }),
  I('pose', 'po-raise', 'Glove Up', 'common', 0, { pose: 'RAISE_R' }),
  I('pose', 'po-both', 'Both Up', 'common', 500, { pose: 'BOTH_UP' }),
  I('pose', 'po-taunt', 'Come On Then', 'rare', 1200, { pose: 'TAUNT' }),
  I('pose', 'po-flex', 'Gun Show', 'rare', 1600, { pose: 'FLEX' }),
  I('pose', 'po-bow', 'Take a Bow', 'epic', 3400, { pose: 'BOW' }),
]
export const SLOTS = { gloves: 'Gloves', shorts: 'Shorts', wraps: 'Wraps', walkout: 'Walkout', ko: 'Knockout', pose: 'Victory pose' }
const BY_ID = new Map(ITEMS.map((i) => [i.id, i]))
export const item = (id) => BY_ID.get(id) ?? null
const STARTER = { gloves: 'gl-red', shorts: 'sh-red', wraps: 'wr-white', walkout: 'wo-none', ko: 'ko-classic', pose: 'po-raise' }
// Colours and effects of an equipped set, for the renderer.
export function gearLook(gear) {
  const g = { ...STARTER, ...gear }
  const gloves = item(g.gloves) ?? item(STARTER.gloves)
  const shorts = item(g.shorts) ?? item(STARTER.shorts)
  const wraps = item(g.wraps) ?? item(STARTER.wraps)
  return { gloves: gloves.gloves, glow: !!gloves.glow, shorts: shorts.shorts, trim: shorts.trim, metal: !!shorts.metal, wraps: wraps.wraps }
}

// --- Upgrades -------------------------------------------------------------------------------
export const UPGRADES = {
  jab: { name: 'Jab', text: 'Jab damage' },
  cross: { name: 'Cross', text: 'Cross damage' },
  kick: { name: 'Kicks', text: 'Kick damage' },
  stamina: { name: 'Stamina', text: 'Faster recovery' },
  chin: { name: 'Chin', text: 'Less head damage' },
  defence: { name: 'Defence', text: 'Stronger guard' },
}
export const UPGRADE_MAX = 10
export const upgradeCost = (level) => Math.round((180 * 1.42 ** level) / 10) * 10
// Career: 3% a level. Online the whole set is worth at most 10%, so skill decides.
export function modsFor(up, online = false) {
  const k = online ? 0.01 : 0.03
  return Object.fromEntries(Object.keys(UPGRADES).map((u) => [u, 1 + k * clampInt(up?.[u] ?? 0, UPGRADE_MAX)]))
}

// --- Levels ---------------------------------------------------------------------------------
export const xpNeed = (level) => 90 + level * 45 // to go from `level` to the next
export function levelOf(xp) {
  let level = 1
  let left = xp
  while (left >= xpNeed(level) && level < 200) left -= xpNeed(level++)
  return { level, into: left, need: xpNeed(level) }
}
export const levelReward = (level) => ({ cash: 100 + level * 15, crates: 1 })

// --- Fight pass, daily reward, challenges, spin, crates -----------------------------------------
export const PASS_STEP = 220 // XP per tier
export const PASS = PASSES[0] // every season's pass has as many steps: passOf(season)
export const passTier = (p) => Math.min(PASS.length, Math.floor(p.passXp / PASS_STEP))
export const DAILY = [{ cash: 100 }, { cash: 150 }, { crates: 1 }, { cash: 250 }, { cash: 350 }, { crates: 1, cash: 200 }, { cash: 1000, crates: 1 }]
export const SPIN = { every: 15 * 60 * 1000, cap: 5, wedges: [
  { id: 'c50', cash: 50, weight: 32 }, { id: 'c100', cash: 100, weight: 28 }, { id: 'c200', cash: 200, weight: 20 }, { id: 'crate', crates: 1, weight: 8 }, { id: 'c400', cash: 400, weight: 10 }, { id: 'c1500', cash: 1500, weight: 2 },
] }
export const CHALLENGES = [
  { id: 'land40', text: 'Land 40 strikes', stat: 'landed', goal: 40, cash: 200 },
  { id: 'win2', text: 'Win 2 fights', stat: 'wins', goal: 2, cash: 250 },
  { id: 'ko1', text: 'Win by knockout', stat: 'kos', goal: 1, cash: 200 },
  { id: 'perfect3', text: '3 perfect blocks', stat: 'perfect', goal: 3, cash: 250 },
  { id: 'counter5', text: 'Land 5 counters', stat: 'counters', goal: 5, cash: 250 },
  { id: 'body10', text: 'Land 10 body kicks', stat: 'body', goal: 10, cash: 200 },
  { id: 'legs10', text: 'Land 10 leg kicks', stat: 'legs', goal: 10, cash: 200 },
  { id: 'fight3', text: 'Finish 3 fights', stat: 'fights', goal: 3, cash: 200 },
  { id: 'combo4', text: 'Land a 4 hit combo', stat: 'combo4', goal: 1, cash: 250 },
  { id: 'slip3', text: 'Dodge 3 strikes', stat: 'slips', goal: 3, cash: 250 },
  { id: 'power3', text: 'Land 3 power strikes', stat: 'heavies', goal: 3, cash: 250 },
  { id: 'cage2', text: 'Slam someone into the cage twice', stat: 'walls', goal: 2, cash: 250 },
  { id: 'rage1', text: 'Use a rage strike', stat: 'rages', goal: 1, cash: 200 },
]
export const challengesOf = (day) => [0, 1, 2].map((i) => CHALLENGES[(day * 3 + i * 4 + (day % 5)) % CHALLENGES.length]).filter((c, i, a) => a.indexOf(c) === i)
// The Rookie Cup: a new player's first quick matches. Every finished fight moves it on and pays; the
// final has to be won.
export const CUP = [{ cash: 150 }, { crates: 1 }, { item: 'gl-rookie' }, { cash: 300 }, { cash: 500, item: 'sh-rookie' }]
// Taking part right now: not finished, and not skipped (which can be undone at any time).
export const inCup = (p) => p.cup < CUP.length && !p.cupOff
// Once: the first win against another player in a quick match.
export const FIRST_WIN = { cash: 500, crates: 1 }
// After two losses in a row the next finished fight pays extra; beating somebody clearly better does too.
export const COMEBACK = 60
export const UNDERDOG = 80
export const FRESH_FIGHTS = 3 // a day, with double XP
export const CRATE_PRICE = 650
export const refundOf = (it) => Math.max(60, Math.round((it.price || 3000) * 0.35))
// Watching videos (Bloxity): progress is counted by the server only.
export const VIDEO_ITEMS = [
  { id: 'fight-crate', name: 'Fight Crate', description: 'One free Fight Crate', videos: 1, kind: 'repeatable', best: false, give: { crates: 1 } },
  { id: 'cash-2x', name: '2x Cash', description: 'Double fight Cash for 10 minutes', videos: 2, kind: 'timed', best: false, give: { boost: 10 * 60 * 1000 } },
  { id: 'neon-gloves', name: 'Neon Gloves', description: 'Glowing gloves, yours forever', videos: 4, kind: 'permanent', best: false, give: { item: 'gl-neon' } },
  { id: 'champ-shorts', name: 'Golden Champion Shorts', description: 'Solid gold, yours forever', videos: 10, kind: 'permanent', best: true, give: { item: 'sh-champ' } },
]

// --- Profile --------------------------------------------------------------------------------
const NUMBERS = ['lossRun', 'xpDay', 'xpFights', 'days', 'fightDay', 'backDay', 'backFights', 'season', 'rp', 'peak', 'seasonFights', 'prestige', 'cash', 'xp', 'passXp', 'wins', 'losses', 'draws', 'knockouts', 'streak', 'bestStreak', 'onlineWins', 'onlineKos', 'onlineStreak', 'fights', 'crates', 'step', 'fastestKo', 'spinAt', 'dailyDay', 'dailyLast', 'challengeDay', 'boostUntil', 'rev']

// A clean profile from a saved document (or null for a new player). Everything is bounded.
export function readProfile(doc, now) {
  const p = {}
  for (const k of NUMBERS) p[k] = clampInt(doc?.[k] ?? 0, k.endsWith('At') || k.endsWith('Until') ? 1e14 : CAP)
  p.spins = doc && Number.isFinite(doc.spins) ? clampInt(doc.spins, 1e6) : 1
  if (!p.spinAt || p.spinAt > now + SPIN.every) p.spinAt = now + SPIN.every
  if (!doc) p.cash = 300
  p.step = Math.min(p.step, LADDER.length)
  p.up = Object.fromEntries(Object.keys(UPGRADES).map((u) => [u, clampInt(doc?.up?.[u] ?? 0, UPGRADE_MAX)]))
  const ids = (v) => (Array.isArray(v) ? [...new Set(v.filter((x) => typeof x === 'string'))] : [])
  p.owned = [...new Set([...Object.values(STARTER), ...ids(doc?.owned).filter((i) => BY_ID.has(i))])]
  p.gear = { ...STARTER }
  for (const s of Object.keys(SLOTS)) {
    const id = doc?.gear?.[s]
    if (item(id)?.slot === s && p.owned.includes(id)) p.gear[s] = id
  }
  // Saves from before the cup: whoever has fought a while is no rookie.
  p.cup = Number.isFinite(doc?.cup) ? clampInt(doc.cup, CUP.length) : p.fights >= CUP.length ? CUP.length : 0
  p.cupWon = doc?.cupWon === true
  p.cupOff = doc?.cupOff === true
  p.firstWin = doc?.firstWin === true // its reward has been taken
  const nums = (v, max) => (Array.isArray(v) ? [...new Set(v.filter((n) => Number.isInteger(n) && n >= 0 && n < max))] : [])
  p.passClaimed = nums(doc?.passClaimed, PASS.length)
  p.dailyClaimed = nums(doc?.dailyClaimed, DAILY.length)
  p.dailyDay = Math.min(p.dailyDay, DAILY.length)
  p.challenge = {}
  for (const c of CHALLENGES) if (Number.isFinite(doc?.challenge?.[c.id])) p.challenge[c.id] = clampInt(doc.challenge[c.id], 1e6)
  p.challengeClaimed = ids(doc?.challengeClaimed)
  p.born = doc ? clampInt(doc.born ?? 0, CAP) : utcDay(now) // first day, for the first-week goals
  p.rp = Math.min(p.rp, 3000)
  p.peak = Math.min(p.peak, DIVISIONS.length - 1)
  p.prestige = Math.min(p.prestige, PRESTIGE.length)
  const amounts = (v, keys, max) => Object.fromEntries(keys.map((k) => [k, Number.isFinite(v?.[k]) ? Math.min(max, Math.max(0, v[k])) : 0]))
  p.life = amounts(doc?.life, LIFE, CAP)
  p.form = amounts(doc?.form, FORM_KEYS, 1e6)
  p.weekClaimed = ids(doc?.weekClaimed)
  p.backClaimed = ids(doc?.backClaimed)
  p.masteryClaimed = ids(doc?.masteryClaimed)
  const placed = (v) => Array.isArray(v) && Number.isInteger(v[0]) && v[0] > 0 && !!DIVISIONS[v[1]]
  p.badges = (Array.isArray(doc?.badges) ? doc.badges : []).filter(placed).slice(-20).map((v) => [v[0], v[1]]) // [season, best division]
  p.prize = placed(doc?.prize) ? [doc.prize[0], doc.prize[1]] : null // of the last season, not taken yet
  p.title = TITLES.some((t) => t.id === doc?.title && t.have(p)) ? doc.title : ''
  p.hideKeys = doc?.hideKeys === true // the list of keys beside a fight is folded away
  p.ribbons = ids(doc?.ribbons).slice(0, 50)
  p.videos = {}
  for (const v of VIDEO_ITEMS) p.videos[v.id] = clampInt(doc?.videos?.[v.id] ?? 0, 20)
  refresh(p, now)
  return p
}

// Time passing: a new day unlocks the next daily reward and new challenges; spins trickle in.
export function refresh(p, now) {
  const day = utcDay(now)
  if (p.dailyLast && day - p.dailyLast >= BACK.away) {
    p.backDay = day
    p.backFights = 0
    p.backClaimed = []
  }
  if (p.xpDay !== day) {
    p.xpDay = day
    p.xpFights = 0
  }
  newSeason(p, now)
  if (p.dailyLast < day) {
    if (p.dailyDay === 0 || p.dailyClaimed.length >= DAILY.length) {
      p.dailyDay = 1
      p.dailyClaimed = []
    } else p.dailyDay = Math.min(DAILY.length, p.dailyDay + 1)
    p.dailyLast = day
  }
  if (p.challengeDay !== day) {
    p.challengeDay = day
    p.challenge = {}
    p.challengeClaimed = []
  }
  while (p.spins < SPIN.cap && now >= p.spinAt) {
    p.spins++
    p.spinAt += SPIN.every
  }
  if (p.spins >= SPIN.cap) p.spinAt = now + SPIN.every
  return p
}

// Six weeks are over: what was earned is handed out, the pass starts again, the rank drops halfway.
function newSeason(p, now) {
  const season = seasonOf(now)
  if (p.season && p.season < season) {
    for (let i = 0; i < passTier(p); i++) if (!p.passClaimed.includes(i)) give(p, passOf(p.season)[i], now)
    if (p.prize) give(p, DIVISIONS[p.prize[1]].prize, now)
    p.prize = p.seasonFights ? [p.season, p.peak] : null
    if (p.prize) p.badges = [...p.badges, p.prize].slice(-20)
    p.passXp = 0
    p.passClaimed = []
    p.rp = Math.floor(p.rp / 2)
    p.peak = divisionOf(p.rp)
    p.seasonFights = 0
  }
  p.season = Math.max(p.season, season)
}

// Gives { cash, crates, item, boost } and returns what the player really got (duplicates pay Cash).
export function give(p, r, now) {
  const got = { cash: r.cash ?? 0, crates: r.crates ?? 0, item: null, refund: 0 }
  if (r.item) {
    const it = item(r.item)
    got.item = r.item
    if (p.owned.includes(r.item)) got.refund = refundOf(it)
    else p.owned.push(r.item)
  }
  if (r.boost) p.boostUntil = Math.max(now, p.boostUntil) + r.boost
  p.cash = Math.min(CAP, p.cash + got.cash + got.refund)
  p.crates += got.crates
  return got
}

function weighted(list, weight, rand) {
  let r = rand() * list.reduce((n, x) => n + weight(x), 0)
  for (const x of list) if ((r -= weight(x)) < 0) return x
  return list.at(-1)
}

const no = (reason) => ({ ok: false, reason })
// Everything a player can ask for outside a fight. Changes `p` only when the answer is ok.
const ACTIONS = {
  buy(p, { id }) {
    const it = item(id)
    if (!it || it.video || it.price <= 0) return no('unknown')
    if (p.owned.includes(id)) return no('owned')
    if (p.cash < it.price) return no('cash')
    p.cash -= it.price
    p.owned.push(id)
    p.gear[it.slot] = id
    return { ok: true, id }
  },
  equip(p, { id }) {
    const it = item(id)
    if (!it || !p.owned.includes(id)) return no('locked')
    p.gear[it.slot] = id
    return { ok: true, id }
  },
  upgrade(p, { id }) {
    if (!Object.hasOwn(UPGRADES, String(id))) return no('unknown')
    const level = p.up[id]
    if (level >= UPGRADE_MAX) return no('max')
    const cost = upgradeCost(level)
    if (p.cash < cost) return no('cash')
    p.cash -= cost
    p.up[id]++
    return { ok: true, id, level: p.up[id] }
  },
  buyCrate(p) {
    if (p.cash < CRATE_PRICE) return no('cash')
    p.cash -= CRATE_PRICE
    p.crates++
    return { ok: true }
  },
  openCrate(p, _a, now, rand) {
    if (p.crates < 1) return no('none')
    p.crates--
    const rarity = weighted(Object.keys(RARITIES), (r) => RARITIES[r].odds, rand)
    const pool = ITEMS.filter((i) => i.rarity === rarity && !i.video && i.price > 0)
    const it = pool[Math.floor(rand() * pool.length)]
    const got = give(p, { item: it.id }, now)
    return { ok: true, id: it.id, rarity, refund: got.refund }
  },
  claimPass(p, { tier }, now) {
    if (!Number.isInteger(tier) || tier < 0 || tier >= passTier(p) || p.passClaimed.includes(tier)) return no('locked')
    p.passClaimed.push(tier)
    return { ok: true, tier, got: give(p, passOf(p.season)[tier], now) }
  },
  claimDaily(p, { day }, now) {
    if (!Number.isInteger(day) || day < 0 || day >= p.dailyDay || p.dailyClaimed.includes(day)) return no('locked')
    p.dailyClaimed.push(day)
    return { ok: true, day, got: give(p, DAILY[day], now) }
  },
  claimChallenge(p, { id }, now) {
    const c = challengesOf(p.challengeDay).find((x) => x.id === id)
    if (!c || (p.challenge[id] ?? 0) < c.goal || p.challengeClaimed.includes(id)) return no('locked')
    p.challengeClaimed.push(id)
    return { ok: true, id, got: give(p, { cash: c.cash }, now) }
  },
  claimWeek(p, { id }, now) {
    const g = WEEK_GOALS.find((x) => x.id === id)
    if (!g || !inFirstWeek(p, utcDay(now)) || g.have(p) < g.goal || p.weekClaimed.includes(id)) return no('locked')
    p.weekClaimed.push(id)
    return { ok: true, got: give(p, g.give, now) }
  },
  claimBack(p, { id }, now) {
    const ready = id === 'gift' || (id === 'mission' && p.backFights >= BACK.fights)
    if (!ready || !isBack(p, utcDay(now)) || p.backClaimed.includes(id)) return no('locked')
    p.backClaimed.push(id)
    return { ok: true, got: give(p, BACK[id], now) }
  },
  claimSeason(p, _a, now) {
    if (!p.prize) return no('locked')
    const [season, division] = p.prize
    p.prize = null
    return { ok: true, season, division, got: give(p, DIVISIONS[division].prize, now) }
  },
  claimMastery(p, { id, tier }, now) {
    const m = MASTERY.find((x) => x.id === id)
    const key = `${id}:${tier}`
    if (!m || ![0, 1, 2].includes(tier) || m.have(p) < m.goals[tier] || p.masteryClaimed.includes(key)) return no('locked')
    p.masteryClaimed.push(key)
    return { ok: true, got: give(p, m.gives[tier], now) }
  },
  skipCup(p, { off }) {
    if (p.cup >= CUP.length) return no('locked')
    p.cupOff = off === true
    return { ok: true }
  },
  setTitle(p, { id }) {
    if (id !== '' && !TITLES.some((t) => t.id === id && t.have(p))) return no('locked')
    p.title = id
    return { ok: true }
  },
  hideKeys(p, { on }) {
    if (typeof on !== 'boolean') return no('unknown')
    p.hideKeys = on
    return { ok: true }
  },
  prestige(p, _a, now) {
    if (p.step < LADDER.length || p.prestige >= PRESTIGE.length) return no('locked')
    p.prestige++
    p.step = 0
    return { ok: true, prestige: p.prestige, got: give(p, PRESTIGE_GIFT, now) }
  },
  claimFirstWin(p, _a, now) {
    if (p.firstWin || p.onlineWins < 1) return no('locked')
    p.firstWin = true
    return { ok: true, got: give(p, FIRST_WIN, now) }
  },
  spin(p, _a, now, rand) {
    if (p.spins < 1) return no('none')
    if (p.spins >= SPIN.cap) p.spinAt = now + SPIN.every
    p.spins--
    const w = weighted(SPIN.wedges, (x) => x.weight, rand)
    return { ok: true, id: w.id, got: give(p, w, now) }
  },
}
export function act(p, action, now, rand = Math.random) {
  const type = action?.type
  if (typeof type !== 'string' || !Object.hasOwn(ACTIONS, type)) return no('unknown')
  refresh(p, now)
  return ACTIONS[type](p, action, now, rand)
}

// --- After a fight ----------------------------------------------------------------------------
// f: the fight state (sim.js); me: this player's corner; mode: 'career' | 'quick' | 'online'.
// mult: live event multipliers { cash, xp }. share: part of the pay that is given (less for fighting
// the same person again and again). cup: counts for the Rookie Cup.
// rank: { target } for a rated fight. underdog: the other one was clearly stronger. bounty: Cash for
// ending the gym champion's streak. Returns everything the results screen shows.
export function settleFight(p, f, me, { mode = 'quick', foeStep = -1, now, mult = {}, share = 1, cup = false, rank = null, underdog = false, bounty = 0 }) {
  refresh(p, now)
  const r = f.result
  const s = f.f[me].s
  const won = r.winner === me
  const draw = r.winner < 0
  const ko = won && (r.method === 'KO' || r.method === 'TKO')
  const quit = r.method === 'FORFEIT' && !won
  const lines = []
  const add = (label, cash) => cash > 0 && lines.push({ label, cash: Math.round(cash * share) })
  p.fights++
  if (won) {
    p.wins++
    p.streak++
    p.bestStreak = Math.max(p.bestStreak, p.streak)
    if (ko) {
      p.knockouts++
      if (!p.fastestKo || r.total < p.fastestKo) p.fastestKo = r.total
    }
  } else if (!draw) {
    p.losses++
    p.streak = 0
  } else p.draws++
  if (mode === 'online') {
    if (won) {
      p.onlineWins++
      p.onlineStreak++
      if (ko) p.onlineKos++
    } else if (!draw) p.onlineStreak = 0
  }
  if (!quit) {
    const tier = mode === 'career' && foeStep >= 0 ? 1 + 0.2 * ladderAt(foeStep).classIndex : 1
    add(won ? 'Win' : draw ? 'Draw' : 'Fight money', (won ? 240 : draw ? 150 : 90) * tier)
    if (ko) add('Knockout', 60 * tier)
    add('Perfect blocks', Math.min(10, s.perfect) * 6)
    add('Counters', Math.min(12, s.counters) * 5)
    if (won && p.streak > 1) add(`${p.streak} win streak`, Math.min(6, p.streak - 1) * 20)
  }
  const comeback = !quit && p.lossRun >= 2
  if (comeback) p.lossRun = 0
  if (!won && !draw && !quit) p.lossRun++
  else if (won) p.lossRun = 0
  const base = lines.reduce((n, l) => n + l.cash, 0) / share // the bonuses below are cut like the rest
  const eventCash = Math.max(1, mult.cash ?? 1)
  if (eventCash > 1) add('Event bonus', base * (eventCash - 1))
  if (p.boostUntil > now) add('2x Cash', base)
  if (comeback) add('Comeback purse', COMEBACK)
  if (won && underdog) add('Underdog win', UNDERDOG)
  if (won) add('Champion’s bounty', bounty)
  const cash = lines.reduce((n, l) => n + l.cash, 0)
  const fresh = !quit && p.xpFights < FRESH_FIGHTS // the first fights of the day
  const xp = quit ? 0 : (fresh ? 2 : 1) * Math.round(((won ? 80 : draw ? 55 : 40) + (ko ? 20 : 0) + Math.min(25, s.landed * 0.5 + s.perfect * 2)) * Math.max(1, mult.xp ?? 1) * share)

  const before = levelOf(p.xp)
  p.cash = Math.min(CAP, p.cash + cash)
  p.xp += xp
  p.passXp += xp
  const after = levelOf(p.xp)
  const levels = []
  for (let l = before.level + 1; l <= after.level; l++) {
    const reward = levelReward(l)
    give(p, reward, now)
    levels.push({ level: l, ...reward })
  }
  let better = ''
  if (!quit) {
    p.xpFights++
    p.seasonFights += rank ? 1 : 0
    if (p.fightDay !== p.xpDay) p.days++
    p.fightDay = p.xpDay
    if (isBack(p, p.xpDay)) p.backFights++
    for (const k of LIFE) p.life[k] += s[k] ?? 0
    better = improve(p.form, s)
  }
  let ranked = null
  if (rank) {
    const from = p.rp
    p.rp = rankAfter(p.rp, rank.target, won ? 1 : draw ? 0.5 : 0, quit)
    p.peak = Math.max(p.peak, divisionOf(p.rp))
    ranked = { from, to: p.rp, up: divisionOf(p.rp) > divisionOf(from) }
  }
  // Career ladder: only beating the next fighter in line moves you up.
  let advanced = false
  let belt = null
  if (mode === 'career' && won && foeStep === p.step && p.step < LADDER.length) {
    if (LADDER[foeStep].champion) belt = LADDER[foeStep].classId
    p.step++
    advanced = true
  }
  let cupStep = null
  if (cup && !quit && inCup(p)) {
    const fight = p.cup + 1
    const final = fight === CUP.length
    if (final && !won) cupStep = { fight, of: CUP.length, again: true }
    else {
      p.cup = fight
      if (final) p.cupWon = true
      cupStep = { fight, of: CUP.length, champion: final, got: give(p, CUP[fight - 1], now) }
    }
  }
  const today = { landed: s.landed, wins: won ? 1 : 0, kos: ko ? 1 : 0, perfect: s.perfect, counters: s.counters, body: s.zones[1], legs: s.zones[2], fights: quit ? 0 : 1, combo4: s.best >= 4 ? 1 : 0, slips: s.slips ?? 0, heavies: s.heavies ?? 0, walls: s.walls ?? 0, rages: s.rages ?? 0 }
  for (const c of challengesOf(p.challengeDay)) p.challenge[c.id] = Math.min(c.goal, (p.challenge[c.id] ?? 0) + today[c.stat])
  return { won, draw, ko, method: r.method, share, cash, xp, lines, before, after, levels, advanced, belt, cup: cupStep, better, rank: ranked, doubleXp: fresh ? { left: FRESH_FIGHTS - p.xpFights } : null, seconds: Math.round(r.total / TICK_RATE) }
}

// Ribbons earned by a finished online fight or career moment (server side).
export const RIBBONS = [
  { key: 'first_blood', name: 'First Blood', description: 'Win your first fight', icon: '🥊', rarity: 'common' },
  { key: 'untouchable', name: 'Untouchable', description: 'Win without taking any damage', icon: '🛡️', rarity: 'epic' },
  { key: 'comeback_king', name: 'Comeback King', description: 'Win after being knocked down twice', icon: '👑', rarity: 'rare' },
  { key: 'ten_second_ko', name: '10-Second KO', description: 'Knock someone out within 10 seconds', icon: '⏱️', rarity: 'epic' },
  { key: 'iron_wall', name: 'Iron Wall', description: '5 perfect blocks in one fight', icon: '🧱', rarity: 'rare' },
  { key: 'on_fire', name: 'On Fire', description: 'Win 5 fights in a row', icon: '🔥', rarity: 'rare' },
  { key: 'champion', name: 'Champion', description: 'Win a career belt', icon: '🏆', rarity: 'rare' },
  { key: 'undisputed', name: 'Undisputed', description: 'Win every career belt', icon: '💎', rarity: 'legendary' },
]
export function ribbonsFor(p, f, me, res) {
  const s = f.f[me]
  const out = []
  if (res.won) {
    out.push('first_blood')
    if (s.s.taken < 0.5 && f.result.method !== 'FORFEIT') out.push('untouchable')
    if (s.kd >= 2) out.push('comeback_king')
    if (res.ko && f.result.total <= 10 * TICK_RATE) out.push('ten_second_ko')
    if (p.streak >= 5) out.push('on_fire')
  }
  if (s.s.perfect >= 5) out.push('iron_wall')
  if (res.belt) out.push('champion')
  if (p.step >= LADDER.length) out.push('undisputed')
  return out.filter((k) => !p.ribbons.includes(k))
}
