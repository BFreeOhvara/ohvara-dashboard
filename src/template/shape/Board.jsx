import { Link } from 'react-router-dom'
import { ap, periodWord } from '../../lib/team1120'
import { Av, Tag } from './bits'
import { placeWords } from './place'

// P1293 — the leaderboard: one ranked list, everywhere. few = the first three and your own place (Overview); else everybody (Team).
export function BoardRows({ rows, few = false, sales = true, most: top = null }) {
  const me = rows.findIndex(a => a.you), most = top || Math.max(1, ...rows.map(a => Number(a.ap) || 0)), show = few ? [...rows.slice(0, 3), ...(me > 2 ? [rows[me]] : [])] : rows
  return (
    <ol className={`nw-rows nw-board-rows${few ? ' is-few' : ''}`}>
      {show.map(a => (
        <li key={a.agent_id || a.id} className={`nw-row${a.you ? ' is-you' : ''}`} data-rank={a.rank}>
          <span className="nw-rank">{a.rank}</span><Av name={a.name} color="blue" />
          <span className="nw-row-t"><b>{a.you ? 'You' : a.name}{a.whatsapp && !few && <Tag>Not on Ohvara yet</Tag>}</b>{!few && sales && a.sales != null && <small>{a.sales} {a.sales === 1 ? 'sale' : 'sales'}</small>}<span className={`nw-bar-b`} aria-hidden="true"><i data-wide="" style={{ width: `${Math.max(2, ((Number(a.ap) || 0) / most) * 100)}%` }} /></span></span>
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
      <header className="nw-card-h"><div className="tp-grow"><h2>Leaderboard</h2></div><span className="nw-mini">{periodWord(period)}</span></header>
      <BoardRows rows={rows} few />
      {placeWords(rows, period) && <p className="nw-quiet nw-under">{placeWords(rows, period)}</p>}
      <Link to={to} className="nw-more nw-foot">See everybody</Link>
    </section>
  )
}
