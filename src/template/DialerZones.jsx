import { Globe } from 'lucide-react'
import { timezoneAbbr } from '../lib/timezones.js'
import { fmtTime } from '../lib/callZones.js'

// P1136 (Brayden, Dec 8) — the time-zone panel in the Dialer's top-right corner: Eastern, Central, Mountain, Pacific,
// open or not, and the hours we can call each one, in the agent's own time; then "Your best time" (all four open).
// The Dialer itself only calls people whose window is open (call_window_ok) and calls the zone that shuts first first.
// P1149: cleaned up as a timeline: each zone's window is a bar on the agent's day, a line marks now, and the best time
// (all four open) is a band behind them.

const TONE = { open: 'is-open', opens: 'is-soon', closed: 'is-shut' }
const H = 3600e3

export function ZonePanel({ z, tz, compact = false }) {
  const now = Date.now()
  const lo = Math.floor(Math.min(...z.rows.map(r => r.from)) / H) * H - H
  const hi = Math.ceil(Math.max(...z.rows.map(r => r.to)) / H) * H + H
  const at = ms => `${Math.max(0, Math.min(100, ((ms - lo) / (hi - lo)) * 100)).toFixed(2)}%`
  const span = (a, b) => ({ left: at(a), width: `calc(${at(b)} - ${at(a)})` })
  const inDay = now > lo && now < hi
  const anyOpen = z.rows.some(r => r.status === 'open')
  return (
    <section className={`fx-tile dl-zones${compact ? ' is-compact' : ''}`} aria-label="When you can call each time zone" data-testid="dialer-zones">
      <header>
        <span className="dl-zones-ic"><Globe size={15} aria-hidden="true" /></span>
        <span className="dl-zones-t"><b>Calling hours</b><small>your time, {timezoneAbbr(tz)}</small></span>
        <span className={`dl-zones-now${anyOpen ? ' is-open' : ''}`}><i aria-hidden="true" />{anyOpen ? 'Calling open' : 'All closed'}</span>
      </header>
      <ul>
        {z.rows.map(r => (
          <li key={r.key} className={TONE[r.status]}>
            <span className="dl-zone-n"><i aria-hidden="true" />{r.label}</span>
            <span className="dl-zone-w">{r.word}</span>
            <span className="dl-zone-h tp-num">{r.hours}{r.someShorter && <small title="A few states in this zone allow fewer hours. The Dialer follows each state’s own hours.">Some states shorter</small>}</span>
            <span className="dl-zone-track" aria-hidden="true">
              {z.best && <em className="dl-zone-best" style={span(z.best.from, z.best.to)} />}
              <b style={span(r.from, r.to)} />
              {inDay && <u style={{ left: at(now) }} />}
            </span>
          </li>
        ))}
      </ul>
      <div className="dl-zone-scale tp-num" aria-hidden="true"><span>{fmtTime(lo, tz)}</span>{inDay && <span className="is-now" style={{ left: at(now) }}>Now</span>}<span>{fmtTime(hi, tz)}</span></div>
      <footer>
        <span><i aria-hidden="true" />Your best time</span>
        <b className="tp-num">{z.best ? z.best.text : 'No hour when all four are open'}</b>
      </footer>
    </section>
  )
}
