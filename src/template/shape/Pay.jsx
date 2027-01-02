import { Link, useLocation } from 'react-router-dom'
import { ChevronRight, TriangleAlert } from 'lucide-react'
import { usePhone } from '../m/phone'
import PayPage from '../Pay1243'
import { thisMonth, usePay } from '../usePay1243'
import { day, dollars } from './book.js'
import Carriers from './Carriers'
import { Page, Tabs } from './ui'
import { useCarriers, useInAgency } from './useAgency'
import { useBook } from './useBook'
import { CARRIERS } from './where'

// P1298 — Pay: Mine, Team (only for who leads one, like today) and Carriers. Mine and Team are today's own page (Pay1243): the month is the blue card,
// then every day. P1302: coming this month, Balance and Reserve are three numbers, then the pay days next to one box with what's next (next): what they owe
// a carrier when there's something, what needs them, the next days money comes in. The same policies and numbers as Clients.
export default function Pay() {
  const q = new URLSearchParams(useLocation().search), phone = usePhone(), leads = !!usePay(thisMonth()).data?.leads, inside = useInAgency(), wait = useCarriers().you.length, at = inside && q.get('view') === 'carriers' ? 'carriers' : leads && q.get('who') ? 'team' : 'mine'
  const tabs = [{ key: 'mine', label: 'Mine', to: '/pay' }, leads && { key: 'team', label: 'Team', to: '/pay?who=team' }, inside && { key: 'carriers', label: 'Carriers', to: CARRIERS, n: wait || null }].filter(Boolean)
  return (
    <Page title="Pay" className={`nw-pay is-${at}`} view={at}>
      {tabs.length > 1 && <div className="nw-bar-t"><Tabs label="Pay" value={at} items={tabs} /></div>}
      {at === 'carriers' ? <Carriers /> : <PayPage phone={phone} next={d => <NextPays owe={d?.real?.here ? d.real.debt : 0} />} />}
    </Page>
  )
}
function NextPays({ owe = 0 }) {
  const { days } = useBook()
  return (
    <section className="nw-days" aria-label="Next pay days" data-next-pay>
      {Number(owe) !== 0 && <p className="nw-owe" data-owe><TriangleAlert size={18} aria-hidden="true" /><span><b>You owe carriers</b><small>A policy fell through after they paid you. It comes off what they pay you next</small></span><b className="nw-num">{dollars(Math.abs(owe))}</b></p>}
      <h2>Next pay days</h2><p className="nw-quiet">What each should be, if the payment goes through</p>
      {!days.length ? <p className="nw-quiet">Nothing is on its way right now. A deal shows here as soon as it has a first payment date.</p>
        : <ul className="nw-rows">{days.slice(0, 5).map(d => (
          <li key={d.on} className="nw-row nw-day" data-day={d.on}>
            <span className="nw-row-t"><b>{day(d.on)}</b><small>{d.rows.map((r, i) => <span key={r.id}>{i > 0 && ', '}<Link to={r.to}>{r.name}</Link></span>)}</small></span>
            <b className="nw-num">{dollars(d.n)}</b>
          </li>))}</ul>}
      {days.length > 5 && <Link to="/clients?show=force" className="nw-more">{days.length - 5} more after that<ChevronRight size={16} aria-hidden="true" /></Link>}
    </section>
  )
}
