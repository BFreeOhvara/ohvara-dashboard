import { useLayoutEffect, useRef } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { ChevronRight } from 'lucide-react'
import { useAccount } from '../kit'
import { usePhone } from '../m/phone'
import PayPage from '../Pay1243'
import { day, dollars } from './book.js'
import Carriers from './Carriers'
import Check from './Check'
import { Card, Page } from './ui'
import { useInAgency } from './useAgency'
import { useBook } from './useBook'

// P1296 — Pay: the month as it is today (Pay1243, Mine and Team too), and beside it the next days money comes in with the check for the first one.
// The same policies and numbers as Clients.
export default function Pay() {
  return new URLSearchParams(useLocation().search).get('view') === 'carriers' ? <Carriers /> : <Money />
}
function Money() {
  const phone = usePhone(), { days } = useBook(), two = useRef(null)
  useBeside(two)
  return (
    <Page title="Pay" className="nw-pay">
      <div className="nw-two nw-pay-two" ref={two}>
        <div className="nw-stack"><PayPage phone={phone} /></div>
        <aside className="nw-side is-flat" aria-label="Next pay days"><NextPays days={days} /></aside>
      </div>
    </Page>
  )
}
// "Needs you" stands under the next pay days when there are two columns, so the calendar is right under the month. It's drawn inside today's own
// Pay, which the real portal uses too, so it's placed there from here: how tall the card above it is, and how tall it is itself.
function useBeside(ref) {
  useLayoutEffect(() => {
    const el = ref.current, stack = el?.querySelector('.nw-stack'), card = el?.querySelector('.nw-side'); if (!stack || !card) return undefined
    const put = () => {
      const side = el.querySelector('.p43-side'); if (side) eye.observe(side)
      el.style.setProperty('--next', `${Math.ceil(card.offsetHeight)}px`); el.style.setProperty('--needs', `${side ? Math.ceil(side.offsetHeight) : 0}px`)
    }
    const eye = new ResizeObserver(put); eye.observe(stack); eye.observe(card); put()
    return () => eye.disconnect()
  }, [ref])
}
function NextPays({ days }) {
  const inside = useInAgency(), me = useAccount()
  return (
    <Card title="Next pay days" sub="What each should be, if the payment goes through" aside={days.length > 0 && <span className="nw-mini">{days.length}</span>} className="nw-days" data-next-pay>
      {!days.length ? <p className="nw-quiet">Nothing is on its way right now. A deal shows here as soon as it has a first payment date.</p>
        : <><Check to={me.name} amount={dollars(days[0].n)} on={days[0].on} /><ul className="nw-rows">{days.slice(0, 5).map(d => (
          <li key={d.on} className="nw-row nw-day" data-day={d.on}>
            <span className="nw-row-t"><b>{day(d.on)}</b><small>{d.rows.map((r, i) => <span key={r.id}>{i > 0 && ', '}<Link to={r.to}>{r.name}</Link></span>)}</small></span>
            <b className="nw-num">{dollars(d.n)}</b>
          </li>))}</ul></>}
      {inside && <Link to="/carriers" className="nw-all" data-rates><span className="tp-grow">What each carrier pays you</span><ChevronRight size={16} aria-hidden="true" /></Link>}
    </Card>
  )
}
