import { Link, useLocation } from 'react-router-dom'
import { Check, ShieldCheck } from 'lucide-react'
import { isNativeApp } from '../../lib/native'
import { usePhoneLayout } from '../../hooks/usePhoneLayout'
import { NativeBillingNote } from '../native/NativeBillingNote'
import { REAL_SERVICING } from '../../hooks/servicingReal'
import { SERVICING_SOON_TITLE, SERVICING_SOON_LINE } from '../../lib/servicing1011.js'
import './lockedWelcome.css'

// A self-signup without paid servicing on the old Book / Submit / Clients pages (BillingGate's 'servicing' view).
// P1114: the welcome, the payment confirm and the "You're in" moment are gone (a new agent lands on the real portal
// with nothing on); this card is all that's left of LockedWelcome. The shell's own version is Products955 ServicingNeeded.

const COVERS = [
  'Packet check: we confirm your client got the policy packet',
  'Review call within the free-look window',
  'Old-policy cancellation when the sale replaced one',
  '12-month chargeback watch, with lapse saves',
]

const SERVICING_COPY = {
  '/agent/submit': { title: 'Submit', text: 'To submit the sales you close and have us service them, start Servicing. Leads includes it for the leads you sell.' },
  '/agent/clients': { title: 'Clients', text: 'Clients you submit for Servicing show up here. Start Servicing to submit your first one.' },
}

const Bullet = ({ children }) => <li><Check size={16} strokeWidth={2.6} aria-hidden="true" /><span>{children}</span></li>

export function AddServicingCard() {
  const { pathname } = useLocation()
  const phone = usePhoneLayout()
  const svcOpen = REAL_SERVICING.useOpen() // P1011: Coming soon, no Start Servicing, until admin opens it
  const { title, text } = SERVICING_COPY[pathname] || SERVICING_COPY['/agent/submit']
  const tile = <span className="lk-tile"><ShieldCheck size={24} strokeWidth={2} aria-hidden="true" /></span>
  if (!svcOpen) {
    return (
      <div className="lk-cq">
        <div className="lk">
          {phone && <h2 className="ph-h1">{title}</h2>}
          <section className="ov-card lk-add" data-soon="servicing">
            {tile}
            <div className="lk-add-t">
              <h3>{SERVICING_SOON_TITLE}</h3>
              <p>{SERVICING_SOON_LINE}</p>
            </div>
          </section>
        </div>
      </div>
    )
  }
  return (
    <div className="lk-cq">
      <div className="lk">
        {phone && <h2 className="ph-h1">{title}</h2>}
        {isNativeApp() ? (
          <>
            <section className="ov-card lk-add">
              {tile}
              <div className="lk-add-t">
                <h3>Servicing isn’t on your account</h3>
                <p>With Servicing, we take over after you close, so your book stays on the books.</p>
              </div>
            </section>
            <NativeBillingNote />
          </>
        ) : (
          <section className="ov-card lk-add">
            {tile}
            <div className="lk-add-t">
              <h3>Start Servicing to submit sales</h3>
              <p>{text}</p>
              <Link to="/agent/billing?add=servicing" className="ov-solid lk-btn">Start Servicing</Link>
            </div>
            <div className="lk-add-covers">
              <b>What Servicing covers</b>
              <ul className="lk-covers">{COVERS.map(c => <Bullet key={c}>{c}</Bullet>)}</ul>
            </div>
          </section>
        )}
      </div>
    </div>
  )
}
