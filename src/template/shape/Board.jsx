import { Link } from 'react-router-dom'
import { Crown } from 'lucide-react'
import { Avatar, Chip } from '../kit'
import { ap } from '../../lib/team1120'
import { placeWords } from './place'

// P1293 — the leaderboard: one ranked list, everywhere. few = the first three and your own place (Overview); else everybody (Team).
export function BoardRows({ rows, few = false, sales = true }) {
  const me = rows.findIndex(a => a.you), show = few ? [...rows.slice(0, 3), ...(me > 2 ? [rows[me]] : [])] : rows
  return (
    <ol className={`nw-rows nw-board-rows${few ? ' is-few' : ''}`}>
      {show.map(a => (
        <li key={a.agent_id || a.id} className={`nw-row${a.you ? ' is-you' : ''}`} data-rank={a.rank}>
          <span className="nw-rank tp-num">{a.rank === 1 ? <Crown size={17} aria-label="1" /> : a.rank}</span>
          <Avatar name={a.name} id={a.agent_id} />
          <span className="nw-row-t"><b>{a.you ? 'You' : a.name}{a.whatsapp && !few && <Chip tone="mute">Not on Ohvara yet</Chip>}</b>{!few && sales && a.sales != null && <small>{a.sales} {a.sales === 1 ? 'sale' : 'sales'}</small>}</span>
          <b className="tp-money">{ap(a.ap)}</b>
        </li>
      ))}
    </ol>
  )
}
export function BoardCard({ rows, period, to }) {
  if (!rows?.length) return null
  return (
    <section className="fx-tile nw-card" aria-label="Leaderboard" data-board-card={period}>
      <header className="nw-card-h"><div className="tp-grow"><h2>Leaderboard</h2></div><Link to={to} className="nw-more">See everybody</Link></header>
      <BoardRows rows={rows} few />
      {placeWords(rows, period) && <p className="nw-quiet nw-under">{placeWords(rows, period)}</p>}
    </section>
  )
}
