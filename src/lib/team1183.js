// P1183 (Dec 15) — the Team tab for every agent on a team, read-only (members' view). Plain logic, no React.
// Data: team_member_page() (migration 339): agents [{ agent_id, name "First L.", avatar_color, leader, you, on_call,
// today|week|month|all: { ap, rank } }], wins [{ agent_id, name, carrier, product, ap, at }], trend { days, months }.
// A member sees AP and rank only: never sales counts, appointments, Dialer numbers, billing or settings.
import { periodOf, periodWord } from './team1120.js'

const num = v => Number(v) || 0

// Who sees the Team tab: the leader/owner (lead) or anyone on a team (my_team().team is set only while it's active).
export const isTeamMember = mine => !!mine?.team?.id && (mine.team.kind === 'house' || mine.team.kind === 'agency')

// Everyone in rank order for the period (the server ranks: AP, ties to more sales, then name).
export function memberBoard(agents = [], period = 'month') {
  const k = periodOf(period)
  return (agents || []).map(a => ({ ...a, ap: num(a[k]?.ap), rank: num(a[k]?.rank) || 999 }))
    .sort((x, y) => x.rank - y.rank || String(x.name).localeCompare(String(y.name)))
    .map((a, i) => ({ ...a, rank: i + 1 }))
}

// The team's AP for the period (the header).
export const memberTotal = (agents = [], period = 'month') => (agents || []).reduce((t, a) => t + num(a[periodOf(period)]?.ap), 0)

// "You're #4 this week" / "You're #1 today" / "You're #2 all time". No row for you (sample edge) → ''.
export function youLine(board = [], period = 'month') {
  const me = (board || []).find(a => a.you)
  if (!me) return ''
  const w = periodWord(period)
  return `You’re #${me.rank} ${w}`
}
// What it takes to move up: "$1,200 AP to pass Ana R." (the person right above you), or the leader's line.
export function nextUp(board = [], money = v => `$${Math.round(num(v)).toLocaleString('en-US')}`) {
  const i = (board || []).findIndex(a => a.you)
  if (i < 0) return ''
  if (i === 0) return board.length > 1 ? 'You’re in front. Keep it there.' : ''
  const above = board[i - 1]
  const gap = Math.max(0, above.ap - board[i].ap)
  return gap > 0 ? `${money(gap)} AP to pass ${above.name}` : `Tied with ${above.name}. One more sale moves you up`
}

// A win's line: "Mutual of Omaha · Term life" (either may be missing).
export const winWhat = w => [w?.carrier, w?.product].filter(Boolean).join(' · ') || 'A sale'
// P1188: WhatsApp sellers who aren't agents yet, as leaderboard rows next to the agents (their id is 'wa:…').
export const withSellers = (agents = [], senders = []) => [...(agents || []), ...(senders || []).map(s => ({ ...s, agent_id: s.id, whatsapp: true }))]
// P1188: where a win came from, when it isn't only the portal: "WhatsApp" or "Ohvara + WhatsApp" (counted once).
export function winFrom(w) {
  const s = w?.sources || []
  if (!s.includes('whatsapp')) return null
  return s.includes('portal') ? 'Ohvara + WhatsApp' : 'WhatsApp'
}
// "Just now", "12 min ago", "3 h ago", "Yesterday", "Mon, Dec 8".
export function winWhen(at, now = Date.now()) {
  const t = Date.parse(at)
  if (!t) return ''
  const m = Math.max(0, Math.round((now - t) / 60000))
  if (m < 2) return 'Just now'
  if (m < 60) return `${m} min ago`
  const h = Math.round(m / 60)
  if (h < 24) return `${h} h ago`
  if (h < 48) return 'Yesterday'
  return new Date(t).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' })
}

// The roster: Team Leader first, then on a call, then by name.
export const memberRoster = (agents = []) => (agents || []).slice()
  .sort((a, b) => Number(!!b.leader) - Number(!!a.leader) || Number(!!b.on_call) - Number(!!a.on_call) || String(a.name).localeCompare(String(b.name)))
