import { useState } from 'react'
import { CreditCard, RotateCcw, CircleAlert, ExternalLink } from 'lucide-react'
import { useSampleBilling, useSampleActions, useDataSource } from './data'
import { useNote } from './kit'
import { paths } from './paths'
import { isNativeApp, openExternal, webUrl } from '../lib/native'
import './spendFailed1119.css'

// P1119 (Brayden, Dec 3) — a declined nightly lead-spend charge: one banner on every agent page (desktop and phone)
// until it's paid. Leads keep running through the day already paid and stop at midnight when the unpaid day starts.
// Update card = Stripe's card form (fixCard); Pay now = charge the declined day again (lead-spend pay_now). The push
// and email went out with the decline (billing_charge_failed); never a text. Sample: only with ?billing=failed.
// No payments inside the phone app (P956): there the button opens Billing on the website.
export const spendFailedWords = f => (f?.lastPaid
  ? { title: 'Your card was declined', line: `Your leads keep running through ${f.lastPaid}. Update your card before then to keep them going.` }
  : { title: 'Your card was declined', line: 'New leads are off until it’s paid. Update your card, then press Pay now.' })

export function SpendFailedBanner({ phone = false }) {
  const { data: b } = useSampleBilling()
  const { fixCard, payNow } = useSampleActions()
  const real = useDataSource() === 'real'
  const note = useNote()
  const [busy, setBusy] = useState(false)
  const f = b?.spendFailed
  if (!f) return null
  const w = spendFailedWords(f)
  const pay = async () => {
    setBusy(true)
    try { await payNow?.() } finally { setBusy(false) }
    if (!real) note(`Paid. ${f.day} is covered. Sample only`)
  }
  return (
    <section className={`sf-note${phone ? ' is-phone' : ''}`} role="alert" data-testid="spend-failed">
      <CircleAlert size={18} className="sf-ic" aria-hidden="true" />
      <span className="sf-t"><b>{w.title}</b><small>{w.line}</small></span>
      {isNativeApp()
        ? <button type="button" className="tp-primary fx-accent" onClick={() => openExternal(webUrl(paths.billing()))}><ExternalLink size={15} />Update card</button>
        : (
          <span className="sf-acts">
            <button type="button" className="tp-primary fx-accent" onClick={() => { fixCard(); if (!real) note('Card updated. Sample only') }}><CreditCard size={15} />Update card</button>
            <button type="button" className="tp-btn ov-ghost" disabled={busy} onClick={pay}><RotateCcw size={15} />Pay now</button>
          </span>
        )}
    </section>
  )
}
