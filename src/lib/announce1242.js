// P1242 — team announcements and contests. Pure helpers, shared by Overview (desktop + phone), the leader's form and the
// tests. An announcement: { id, title, body, picture, by, at, ends_at, ended_at, goal, count_from, prize, read, reads, people,
// discord, board: [{ id, name, sales, ap, you, color }] }. goal = null | 'sales' | 'ap'. The board is the leaderboard's own
// sales (agents and WhatsApp sellers) between count_from and the end.
import { ap } from './team1120.js'

export const GOALS = [['', 'No goal'], ['sales', 'Most sales'], ['ap', 'Most AP']]
export const TITLE_MAX = 80
export const BODY_MAX = 600
export const PRIZE_MAX = 120
export const BELL_A_DAY = 2
export const ZONE = 'America/Chicago'   // a contest runs on the team's Central clock, like the Discord leaderboard

const num = v => Number(v) || 0
const first = n => String(n || '').trim().split(/\s+/)[0] || 'Someone'
const sales = n => `${n} ${n === 1 ? 'sale' : 'sales'}`
export const isContest = a => a?.goal === 'sales' || a?.goal === 'ap'
export const isOver = (a, now = Date.now()) => !!a?.ended_at || (!!a?.ends_at && Date.parse(a.ends_at) <= now)

// Ranked by the goal; the other number breaks a tie, and only people level on both share a place.
export function standings(board = [], goal = 'sales') {
  const [a, b] = goal === 'ap' ? ['ap', 'sales'] : ['sales', 'ap']
  const rows = (board || []).filter(p => num(p.sales) > 0)
    .sort((x, y) => num(y[a]) - num(x[a]) || num(y[b]) - num(x[b]) || String(x.name).localeCompare(String(y.name)))
  let place = 0
  return rows.map((p, i) => {
    const same = i > 0 && num(rows[i - 1][a]) === num(p[a]) && num(rows[i - 1][b]) === num(p[b])
    if (!same) place = i + 1
    return { ...p, place }
  })
}
export const scoreWord = (p, goal) => (goal === 'ap' ? `${ap(p?.ap)} AP` : sales(num(p?.sales)))

// Where the viewer stands: "You're 2 sales away from 1st".
export function awayLine(board = [], goal = 'sales') {
  const rank = standings(board, goal)
  const top = rank[0]
  if (!top) return 'No sales yet. The first one takes the lead.'
  const me = rank.find(p => p.you)
  if (me?.place === 1) {
    if (rank.some(p => !p.you && p.place === 1)) return 'You’re tied for 1st'
    const next = rank.find(p => !p.you)
    const lead = next ? num(me[goal]) - num(next[goal]) : 0
    return lead > 0 ? `You’re in 1st, ${goal === 'ap' ? `${ap(lead)} AP` : sales(lead)} ahead` : 'You’re in 1st'
  }
  const gap = num(top[goal]) - num(me?.[goal])
  if (gap > 0) return `You’re ${goal === 'ap' ? `${ap(gap)} AP` : sales(gap)} away from 1st`
  return `Level with ${first(top.name)} on ${goal === 'ap' ? 'AP' : 'sales'}. ${first(top.name)} is ahead on ${goal === 'ap' ? 'sales' : 'AP'}.`
}
// How it finished: "Dev P. won with 5 sales".
export function resultLine(board = [], goal = 'sales') {
  const win = standings(board, goal).filter(p => p.place === 1)
  if (!win.length) return 'No sales counted'
  const who = win.map(p => (p.you ? 'You' : p.name))
  return `${who.length > 1 ? `${who.slice(0, -1).join(', ')} and ${who[who.length - 1]} tied` : `${who[0]} won`} with ${scoreWord(win[0], goal)}`
}

const part = (at, o) => new Intl.DateTimeFormat('en-US', { timeZone: ZONE, ...o }).format(new Date(at))
const dayKey = at => part(at, { year: 'numeric', month: '2-digit', day: '2-digit' })
export function whenWord(at, now = Date.now()) {
  if (dayKey(at) === dayKey(now)) return `Today, ${part(at, { hour: 'numeric', minute: '2-digit' })}`
  if (dayKey(at) === dayKey(now - 864e5)) return 'Yesterday'
  return part(at, { month: 'short', day: 'numeric' })
}
export function endsWord(a, now = Date.now()) {
  if (!a?.ends_at && !a?.ended_at) return ''
  if (isOver(a, now)) return `Ended ${part(a.ended_at || a.ends_at, { month: 'short', day: 'numeric' })}`
  if (dayKey(a.ends_at) === dayKey(now)) return 'Ends tonight'
  const far = Date.parse(a.ends_at) - now > 6 * 864e5
  return `Ends ${part(a.ends_at, far ? { month: 'short', day: 'numeric' } : { weekday: 'long' })}`
}
export const readWord = a => `${num(a?.reads)} of ${num(a?.people)} read it`

// The form's end choices, as days on the Central clock (YYYY-MM-DD); it ends at the end of that day.
const ymd = d => d.toISOString().slice(0, 10)
export function endDays(now = Date.now()) {
  const [m, d, y] = dayKey(now).split('/').map(Number)
  const t = new Date(Date.UTC(y, m - 1, d)); const plus = n => new Date(t.getTime() + n * 864e5)
  return { today: ymd(t), friday: ymd(plus((5 - t.getUTCDay() + 7) % 7)), sunday: ymd(plus((7 - t.getUTCDay()) % 7)), month: ymd(new Date(Date.UTC(y, m, 0))) }
}
// The last second of a Central day, as an instant (summer and winter time both handled).
export function dayEnd(day) {
  const guess = Date.parse(`${day}T23:59:59Z`)
  for (const h of [5, 6]) if (dayKey(guess + h * 36e5) === dayKey(Date.parse(`${day}T18:00:00Z`)) && part(guess + h * 36e5, { hour: 'numeric', hourCycle: 'h23' }) === '23') return new Date(guess + h * 36e5).toISOString()
  return new Date(guess + 6 * 36e5).toISOString()
}

// What stops a post, in the form's words; '' = ready.
export function problem(v, now = Date.now()) {
  if (String(v?.title || '').trim().length < 3) return 'Add a title.'
  if (!isContest(v) && !String(v?.body || '').trim()) return 'Write what you want to tell them.'
  if (isContest(v) && !v.end) return 'Pick the day the contest ends.'
  if (v?.end && Date.parse(dayEnd(v.end)) <= now) return 'Pick an end day that hasn’t passed.'
  return ''
}
// What a member's Overview shows: the newest unread one as the card; a contest they've read stays as one slim line until it ends.
export function memberView(list = [], now = Date.now()) {
  const live = (list || []).filter(a => !isOver(a, now)).sort((a, b) => Date.parse(b.at) - Date.parse(a.at))
  const unread = live.filter(a => !a.read)
  return { card: unread[0] || null, more: Math.max(0, unread.length - 1), line: unread.length ? null : live.find(isContest) || null, live, past: (list || []).filter(a => isOver(a, now) || a.read) }
}
