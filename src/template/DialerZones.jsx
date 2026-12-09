import { Globe } from 'lucide-react'
import { timezoneAbbr } from '../lib/timezones.js'

// P1136 (Brayden, Dec 8) — the time-zone panel in the Dialer's top-right corner: Eastern, Central, Mountain, Pacific,
// open or not, and the hours we can call each one, in the agent's own time; then "Your best time" (all four open).
// The Dialer itself only calls people whose window is open (call_window_ok) and calls the zone that shuts first first.

const TONE = { open: 'is-open', opens: 'is-soon', closed: 'is-shut' }

export function ZonePanel({ z, tz, compact = false }) {
  return (
    <section className={`dl-zones${compact ? ' is-compact' : ''}`} aria-label="When you can call each time zone" data-testid="dialer-zones">
      <header><Globe size={14} aria-hidden="true" /><b>Calling hours</b><small>your time, {timezoneAbbr(tz)}</small></header>
      <ul>
        {z.rows.map(r => (
          <li key={r.key} className={TONE[r.status]}>
            <span className="dl-zone-n"><i aria-hidden="true" />{r.label}</span>
            <span className="dl-zone-w">{r.word}</span>
            <span className="dl-zone-h tp-num">{r.hours}{r.someShorter && <small title="A few states in this zone allow fewer hours. The Dialer follows each state’s own hours.">Some states shorter</small>}</span>
          </li>
        ))}
      </ul>
      <footer>
        <span>Your best time</span>
        <b className="tp-num">{z.best ? z.best.text : 'No hour when all four are open'}</b>
      </footer>
    </section>
  )
}
