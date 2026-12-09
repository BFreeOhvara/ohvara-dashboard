import { CalendarCheck2 } from 'lucide-react'
import { useSampleBilling } from './data'
import { goLiveOf } from '../lib/liveDay'
import './golive1135.css'

// P1135 — the go-live line (lib/liveDay.js liveLine, Brayden's words, Dec 8). Shown on Overview and Billing from the
// moment the first Fresh leads payment is in until the first live day starts (b.liveOn, real: my_billing.leads_live_on;
// sample: ?start=soon). Only the day: never a time.
export function GoLiveNote({ className = '', i = 0 }) {
  const { data: b } = useSampleBilling()
  const line = goLiveOf(b)
  if (!line) return null
  return (
    <section className={`fx-tile gl-note ${className}`.trim()} style={{ '--i': i }} aria-label="When your leads start" data-testid="go-live">
      <CalendarCheck2 size={18} aria-hidden="true" />
      <p>{line}</p>
    </section>
  )
}
