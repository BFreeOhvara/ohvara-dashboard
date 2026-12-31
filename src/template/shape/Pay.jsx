import { Link, useLocation } from 'react-router-dom'
import { ChevronRight } from 'lucide-react'
import { usePhone } from '../m/phone'
import PayPage from '../Pay1243'
import { thisMonth, usePay } from '../usePay1243'
import { day, dollars } from './book.js'
import Carriers from './Carriers'
import { Card, Page, Tabs } from './ui'
import { useCarriers, useInAgency } from './useAgency'
import { useBook } from './useBook'
import { CARRIERS } from './where'

// P1298 — Pay: Mine, Team (only for who leads one, like today) and Carriers. Mine and Team are today's own page (Pay1243): the month is the blue card,
// then every day. Beside it the next days money comes in. The same policies and numbers as Clients.
export default function Pay() {
  const q = new URLSearchParams(useLocation().search), phone = usePhone(), leads = !!usePay(thisMonth()).data?.leads, inside = useInAgency(), wait = useCarriers().you.length, at = inside && q.get('view') === 'carriers' ? 'carriers' : leads && q.get('who') ? 'team' : 'mine'
  const tabs = [{ key: 'mine', label: 'Mine', to: '/pay' }, leads && { key: 'team', label: 'Team', to: '/pay?who=team' }, inside && { key: 'carriers', label: 'Carriers', to: CARRIERS, n: wait || null }].filter(Boolean)
  return (
    <Page title="Pay" className={`nw-pay is-${at}`} view={at}>
      {tabs.length > 1 && <div className="nw-bar-t"><Tabs label="Pay" value={at} items={tabs} /></div>}
      {at === 'carriers' ? <Carriers /> : <div className={at === 'mine' ? 'nw-two nw-pay-two' : ''}>
        <div className="nw-stack"><PayPage phone={phone} /></div>
        {at === 'mine' && <aside className="nw-side is-flat" aria-label="Next pay days"><NextPays /></aside>}
      </div>}
    </Page>
  )
}
function NextPays() {
  const { days } = useBook()
  return (
    <Card title="Next pay days" sub="What each should be, if the payment goes through" className="nw-days" data-next-pay>
      {!days.length ? <p className="nw-quiet">Nothing is on its way right now. A deal shows here as soon as it has a first payment date.</p>
        : <ul className="nw-rows">{days.slice(0, 5).map(d => (
          <li key={d.on} className="nw-row nw-day" data-day={d.on}>
            <span className="nw-row-t"><b>{day(d.on)}</b><small>{d.rows.map((r, i) => <span key={r.id}>{i > 0 && ', '}<Link to={r.to}>{r.name}</Link></span>)}</small></span>
            <b className="nw-num">{dollars(d.n)}</b>
          </li>))}</ul>}
      {days.length > 5 && <Link to="/clients?show=force" className="nw-more">{days.length - 5} more after that<ChevronRight size={16} aria-hidden="true" /></Link>}
    </Card>
  )
}
