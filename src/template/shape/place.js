import { useLocation, useNavigate } from 'react-router-dom'
import { PERIODS, ap, periodWord } from '../../lib/team1120'

// P1293 — the words and numbers around a leaderboard: your place, the team's total, and the time picker (kept in the address).
export function placeWords(rows, period) {
  const i = rows.findIndex(a => a.you), when = periodWord(period), gap = i > 0 ? Math.round(rows[i - 1].ap - rows[i].ap) : 0
  if (i < 0) return ''
  const who = i > 0 ? rows[i - 1].name.replace(/\.$/, '') : ''
  if (!(rows[i].ap > 0)) return `One deal puts you on the board ${when}.`
  return i === 0 ? `You’re first ${when}.` : gap > 0 ? `${ap(gap)} more and you pass ${who}.` : `You’re tied with ${who}.`
}
export const totalsOf = (rows, plus = []) => [['Team AP', ap(rows.reduce((t, a) => t + (Number(a.ap) || 0), 0))], ...plus]
export function usePeriod(quiet = false) {
  const { search, pathname } = useLocation(), go = useNavigate(), raw = new URLSearchParams(search).get('period'), period = PERIODS.some(([k]) => k === raw) ? raw : quiet ? 'month' : 'week'
  return [period, k => { const q = new URLSearchParams(search); q.set('period', k); go(`${pathname}?${q}`, { replace: true }) }]
}
