// P1282 — the leaderboard on Overview, for everyone on a team: the top three and your own place. Tap it for the full one on
// Team. The same numbers as the Team page (my_team_place = team_member_page). This week, or this month while nobody has a sale
// this week; never a row of zeros.
import { Link } from 'react-router-dom'
import { ChevronRight, Crown } from 'lucide-react'
import { boardTop, money, placeLine } from '../lib/deals1282.js'
import { Avatar } from './kit'
import { paths } from './paths'
import { useTeamPlace } from './useDeals1282'
import './submitDeal1282.css'

export function BoardCard({ phone = false }) {
  const { board, leads } = useTeamPlace()
  if (!board) return null
  const top = boardTop(board); const month = board.period === 'month'
  const to = `${paths.team()}?${leads ? 'tab=board&' : ''}period=${board.period}`
  return (
    <Link to={to} state={phone ? { tab: 'home' } : undefined} className={`${phone ? 'ma-glass ma-rise is-phone' : 'fx-tile'} sd-board`} data-board-card={board.period} aria-label="Open the leaderboard">
      <span className="sd-board-h"><span><h2>Leaderboard</h2><small>{board.said || (month ? 'This month' : 'This week')}</small></span><ChevronRight size={17} aria-hidden="true" /></span>
      {top.length ? <ol>{top.map(a => (
        <li key={a.agent_id} className={a.you ? 'is-you' : undefined}><span className="sd-n tp-money">{a.rank === 1 ? <Crown size={16} aria-label="1" /> : a.rank}</span><Avatar name={a.name} id={a.agent_id} /><b>{a.name}{a.you ? ' (you)' : ''}</b><span className="tp-money">{money(a.ap)}</span></li>
      ))}</ol> : <p>No sales yet this month. The first one lands on top.</p>}
      {top.length > 0 && <p className="sd-you" data-board-you>{placeLine(board)}</p>}
    </Link>
  )
}
