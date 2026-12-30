// Long-term progress: seasons and divisions, first-week and welcome-back goals, mastery, titles and
// prestige. Tables and small pure functions; economy.js applies them to a profile. All of it gives
// Cash, crates, looks or status, never an advantage in a fight.
import { LADDER } from './ladder.js'

const DAY = 86_400_000

// --- Seasons: six weeks, Monday to Sunday (UTC) -------------------------------------------------
export const SEASON_DAYS = 42
const FIRST_SEASON = Date.UTC(2026, 11, 28)
export const seasonOf = (now) => Math.max(0, Math.floor((now - FIRST_SEASON) / (SEASON_DAYS * DAY))) + 1
export const seasonEnds = (season) => FIRST_SEASON + season * SEASON_DAYS * DAY
const THEMES = ['Frostbite', 'Wildfire', 'Night Shift']
export const seasonName = (season) => THEMES[(season - 1) % THEMES.length]

// `from`: rank points where it begins. Nobody falls out of a division they reached this season.
export const DIVISIONS = [
  { id: 'bronze', name: 'Bronze', from: 0, color: '#c98650', prize: { cash: 300 } },
  { id: 'silver', name: 'Silver', from: 300, color: '#c3ccdb', prize: { cash: 600, crates: 1 } },
  { id: 'gold', name: 'Gold', from: 600, color: '#ffc93c', prize: { cash: 1000, crates: 2 } },
  { id: 'platinum', name: 'Platinum', from: 900, color: '#5fe0d0', prize: { cash: 1500, crates: 3 } },
  { id: 'diamond', name: 'Diamond', from: 1200, color: '#7fb4ff', prize: { cash: 2500, crates: 4 } },
  { id: 'champion', name: 'Champion', from: 1500, color: '#ff5a6a', prize: { cash: 4000, crates: 5 } },
]
export const divisionOf = (rp) => DIVISIONS.findLastIndex((d) => rp >= d.from)
// Points after a rated fight. target: where the player's skill belongs; being far below it wins more
// and loses less.
export function rankAfter(rp, target, score, quit) {
  const pull = Math.max(-8, Math.min(12, (target - rp) / 25))
  const d = quit ? -25 : score === 1 ? 20 + pull : score === 0 ? pull - 18 : 0
  return Math.min(3000, Math.max(DIVISIONS[divisionOf(rp)].from, Math.round(rp + d)))
}

// The fight pass of a season: the same steps, other items. Three passes take turns.
const PASS_ITEMS = [
  ['wr-mint', 'gl-ice', 'wo-smoke', 'sh-violet', 'gl-s1', 'sh-s1'],
  ['wr-pink', 'gl-tan', 'wo-confetti', 'sh-tiger', 'gl-s2', 'sh-s2'],
  ['wr-black', 'gl-black', 'ko-stars', 'po-taunt', 'gl-s3', 'sh-s3'],
]
const passWith = (it) => [
  { cash: 150 }, { crates: 1 }, { cash: 250 }, { item: it[0] }, { cash: 300 }, { crates: 1 }, { cash: 350 }, { item: it[1] }, { crates: 2 }, { cash: 500 },
  { item: it[2] }, { cash: 600 }, { crates: 2 }, { item: it[3] }, { cash: 800 }, { crates: 2 }, { item: it[4] }, { cash: 1000 }, { crates: 3 }, { item: it[5] },
]
export const PASSES = PASS_ITEMS.map(passWith)
export const passOf = (season) => PASSES[(Math.max(1, season) - 1) % PASSES.length]

// --- First week and coming back -----------------------------------------------------------------
export const WEEK_DAYS = 7
export const WEEK_GOALS = [
  { id: 'perfect', text: 'Your first perfect block', goal: 1, have: (p) => p.life.perfect, give: { cash: 150 } },
  { id: 'ko', text: 'Your first knockout', goal: 1, have: (p) => p.knockouts, give: { cash: 150 } },
  { id: 'counter', text: 'Land 10 counters', goal: 10, have: (p) => p.life.counters, give: { cash: 200 } },
  { id: 'train', text: 'Train 3 times', goal: 3, have: (p) => Object.values(p.up).reduce((n, v) => n + v, 0), give: { crates: 1 } },
  { id: 'fights', text: 'Finish 10 fights', goal: 10, have: (p) => p.fights, give: { cash: 300 } },
  { id: 'career', text: 'Beat 3 career fighters', goal: 3, have: (p) => p.step, give: { crates: 1 } },
  { id: 'days', text: 'Fight on 3 different days', goal: 3, have: (p) => p.days, give: { cash: 500, crates: 1 } },
]
export const inFirstWeek = (p, day) => p.born > 0 && day < p.born + WEEK_DAYS
// Away for a week or more: a gift, and a small mission for the next three days.
export const BACK = { away: 7, days: 3, fights: 3, gift: { crates: 2 }, mission: { cash: 600 } }
export const isBack = (p, day) => p.backDay > 0 && day < p.backDay + BACK.days

// --- Mastery and titles --------------------------------------------------------------------------
export const LIFE = ['landed', 'perfect', 'counters', 'slips', 'heavies']
const M = (id, name, text, have, goals, title, item) => ({ id, name, text, have, goals, title, gives: [{ cash: 250 }, { crates: 2 }, { item }] })
export const MASTERY = [
  M('counters', 'Counter-puncher', 'Counters landed', (p) => p.life.counters, [25, 100, 400], 'Counter King', 'gl-viper'),
  M('perfect', 'Iron guard', 'Perfect blocks', (p) => p.life.perfect, [15, 60, 250], 'The Wall', 'wr-iron'),
  M('slips', 'Quick feet', 'Strikes dodged', (p) => p.life.slips, [15, 60, 250], 'Ghost', 'sh-ghost'),
  M('heavies', 'Power hitter', 'Power strikes landed', (p) => p.life.heavies, [15, 60, 250], 'Wrecking Ball', 'sh-forge'),
  M('kos', 'Finisher', 'Knockouts', (p) => p.knockouts, [10, 50, 200], 'Lights Out', 'gl-thunder'),
  M('wins', 'Gym regular', 'Online wins against players', (p) => p.onlineWins, [10, 50, 200], 'House Favourite', 'wr-crown'),
]
// A title comes with the second step of a mastery, or from something only few do.
export const TITLES = [
  { id: 'rookie', name: 'Rookie Champion', how: 'Win the Rookie Cup', have: (p) => p.cupWon },
  ...MASTERY.map((m) => ({ id: m.id, name: m.title, how: `${m.text}: ${m.goals[1]}`, have: (p) => m.have(p) >= m.goals[1] })),
  { id: 'undisputed', name: 'Undisputed', how: 'Win every career belt', have: (p) => p.prestige > 0 || p.step >= LADDER.length },
  { id: 'legend', name: 'Living Legend', how: 'Reach the last prestige', have: (p) => p.prestige >= PRESTIGE.length },
  { id: 'apex', name: 'Season Champion', how: 'End a season in Champion', have: (p) => p.badges.some(([, d]) => d === DIVISIONS.length - 1) },
]
export const titleName = (id) => TITLES.find((t) => t.id === id)?.name ?? ''

// --- Prestige: the career again, against better opponents, for a belt of another colour ---------------
export const PRESTIGE = [
  { name: 'Bronze belt', color: '#c98650' }, { name: 'Emerald belt', color: '#3fd58a' }, { name: 'Sapphire belt', color: '#4a95ff' }, { name: 'Ruby belt', color: '#ff4a5e' }, { name: 'Obsidian belt', color: '#9a7bff' },
]
export const PRESTIGE_GIFT = { cash: 1500, crates: 3 }
// Every fighter closes 15% of the distance to the very best per prestige: quicker and cleaner, with
// the same health and damage. Undefined: the ladder's own level.
export const careerLevel = (step, prestige) => {
  if (!prestige) return undefined
  const { level } = LADDER[Math.min(step, LADDER.length - 1)]
  return Math.round((level + (1 - level) * 0.15 * prestige) * 1000) / 1000
}

// --- After a fight: what this player did better than usual --------------------------------------------
const FORM = [
  ['counters', (v) => `${v} counters`], ['perfect', (v) => `${v} perfect block${v > 1 ? 's' : ''}`], ['slips', (v) => `${v} strikes dodged`], ['landed', (v) => `${v} strikes landed`],
]
// form: running averages of this player, { n, acc, ... }. Updates it and returns a line or ''.
export function improve(form, s) {
  const now = { acc: s.thrown >= 10 ? (s.landed / s.thrown) * 100 : null }
  for (const [k] of FORM) now[k] = s[k] ?? 0
  let best = 0.2
  let text = ''
  if (form.n >= 2) {
    if (now.acc !== null && now.acc >= form.acc + 5 && now.acc / Math.max(1, form.acc) - 1 > best) {
      best = now.acc / Math.max(1, form.acc) - 1
      text = `${Math.round(now.acc)}% accuracy, you average ${Math.round(form.acc)}%`
    }
    for (const [k, say] of FORM) {
      const gain = now[k] / Math.max(0.5, form[k]) - 1
      if (now[k] >= form[k] + 1 && gain > best) {
        best = gain
        text = `${say(now[k])}, you average ${form[k].toFixed(1)}`
      }
    }
  }
  const w = form.n < 5 ? 1 / (form.n + 1) : 0.2
  for (const k of Object.keys(now)) if (now[k] !== null) form[k] = Math.round((form[k] + (now[k] - form[k]) * w) * 100) / 100
  form.n = Math.min(1e6, form.n + 1)
  return text
}
export const FORM_KEYS = ['n', 'acc', ...FORM.map(([k]) => k)]
