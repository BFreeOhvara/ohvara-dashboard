import { Link } from 'react-router-dom'
import { ChevronRight } from 'lucide-react'
import { usePhone } from '../m/phone'
import PayPage from '../Pay1243'
import { day, dollars } from './book.js'
import { Card, Page } from './ui'
import { useInAgency } from './useAgency'
import { useBook } from './useBook'

// P1293 — Pay: the next days money comes in, without a tap, then the month as it is today (Pay1243). The same policies and numbers as Clients.
export default function Pay() {
  const phone = usePhone(), { days } = useBook()
  return (
    <Page title="Pay" className="nw-pay">
      <div className="nw-two">
        <div className="nw-stack"><PayPage phone={phone} /></div>
        <aside className="nw-side is-flat" aria-label="Next pay days"><NextPays days={days} /></aside>
      </div>
    </Page>
  )
}
function NextPays({ days }) {
  const inside = useInAgency()
  return (
    <Card title="Next pay days" sub="What each should be, if the payment goes through" className="nw-days" data-next-pay>
      {!days.length ? <p className="nw-quiet">Nothing is on its way right now. A deal shows here as soon as it has a first payment date.</p>
        : <ul className="nw-rows">{days.slice(0, 5).map(d => (
          <li key={d.on} className="nw-day" data-day={d.on}>
            <span className="nw-row-t"><b>{day(d.on)}</b><small>{d.rows.map((r, i) => <span key={r.id}>{i > 0 && ', '}<Link to={r.to}>{r.name}</Link></span>)}</small></span>
            <b className="tp-money">{dollars(d.n)}</b>
          </li>))}</ul>}
      {inside && <Link to="/carriers" className="nw-all" data-rates><span className="tp-grow">What each carrier pays you</span><ChevronRight size={16} aria-hidden="true" /></Link>}
    </Card>
  )
}
