import { Link } from 'react-router-dom'
import { useNews } from '../Announce1242'
import { isContest, isOver } from '../../lib/announce1242.js'
import { CONTEST } from './agency.js'
import { useInAgency } from './useAgency'
import { dollars } from './book.js'
import { Card } from './ui'

// P1293 — contests, next to the leaderboard they're won on: the team's own (a tap opens the announcement) and the whole agency's, with their place in it.
export default function Contests() {
  const news = useNews(false), inside = useInAgency(), ours = news.on ? news.rows.filter(a => isContest(a) && !isOver(a, news.now)) : []
  if (!ours.length && !inside) return null
  const x = CONTEST
  return (
    <Card title="Contests" data-contests>
      <ul className="nw-rows">
        {ours.map(a => <li key={a.id} className="nw-row"><Link to={`/?announcement=${a.id}`} className="nw-cover" aria-label={`Open ${a.title}`} /><span className="nw-row-t"><b>{a.title}</b><small>Your team{a.prize ? ` · ${a.prize}` : ''}</small></span></li>)}
        {inside && <li className="nw-row"><span className="nw-row-t"><b>{x.title}</b><small>{x.by} · {x.prize}. {x.ends}</small></span><span className="nw-place"><b className="tp-num">{x.place} of {x.of}</b><small><span className="tp-money">{dollars(x.behind).replace('.00', '')}</span> from the top 25</small></span></li>}
      </ul>
    </Card>
  )
}
