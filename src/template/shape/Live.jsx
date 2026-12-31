import { createPortal } from 'react-dom'
import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { useSampleSettings } from '../data'
import { Switch, useNote } from '../kit'
import { liveFacts, liveAt } from '../agentView'
import { hoursWords, transfersToday } from '../hotList1181'
import { useLiveSwitch, backOnWords } from '../liveSwitch'
import { LiveSwitchMenu } from '../LiveToggle'
import { beside } from './beside'
import { useIntoView } from './useIntoView'
import { Btn, Card } from './ui'

// P1296 — live transfers: on or off, what today brought, the last ones, and when they ring. Tapping the words has the choices ("Off for 1 hour").
// "Live transfers" in the left menu opens Leads on this card.
export function Live({ leads = [], past = [], draw, named = false }) {
  const sw = useLiveSwitch(), note = useNote(), { data: settings } = useSampleSettings(), [at, setAt] = useState(null), [open, setOpen] = useState(false), today = transfersToday(leads), box = useIntoView(named)
  const set = async v => { const err = await sw.set(v, null); if (err) note.bad(err); else note(v ? 'Live transfers on. They ring your phone' : 'Live transfers off. We book callers instead') }
  const line = sw.on ? (today.total > 0 ? `${today.answered} of ${today.total} answered today` : 'They ring your phone') : sw.offUntil ? backOnWords(sw.offUntil, settings?.timeZone) : 'We book callers on your calendar instead'
  return (
    <div className="nw-named" ref={box}><Card className="nw-livecard" aria-label="Live transfers" data-live-card>
      <div className="nw-live" data-live={sw.on ? 'on' : 'off'}>
        <button type="button" className="nw-live-t" aria-haspopup="dialog" onClick={e => { setAt(beside(e, 'under')); setOpen(true) }}><b>Live transfers {sw.on ? 'on' : 'off'}</b><small>{line}</small></button>
        <Switch on={sw.on} label="Taking live transfers" onChange={set} />
      </div>
      {past.length > 0 && <ul className="nw-rows">{past.slice(0, 3).map(draw)}</ul>}
      {past.length > 3 && <Link to="/leads?tab=hot" className="nw-more">See all {past.length}</Link>}
      <p className="nw-hint nw-foot">They ring you {hoursWords(settings?.week) || 'in the hours you pick'}. <Link to="/settings">Change your hours</Link></p>
      {createPortal(<LiveSwitchMenu open={open} onClose={() => setOpen(false)} at={at} />, document.body)}
    </Card></div>
  )
}

// Somebody ringing right now. They answer on their phone, so the button opens who it is.
const BARS = [10, 22, 34, 18, 44, 28, 52, 36, 20, 46, 30, 58, 24, 40, 16, 48, 34, 26, 54, 22, 38, 14, 30, 44, 20, 50, 28, 36, 12, 24, 42, 18, 32, 26, 46, 14, 22, 36, 16, 28, 40, 20, 30, 12, 24, 34, 18, 26]
export function RingingCard({ r }) {
  const [secs, setSecs] = useState(() => { const s = Math.round((Date.now() - Date.parse(liveAt(r.lead))) / 1000); return s >= 0 && s < 60 ? s : 4 }), facts = liveFacts(r.lead).filter(([k]) => ['Age', 'Lives in', 'Wants'].includes(k)).map(([k, v]) => (k === 'Age' ? `Age ${v}` : v)).join(', ')
  useEffect(() => { const t = setInterval(() => setSecs(s => s + 1), 1000); return () => clearInterval(t) }, [])
  return (
    <section className="nl-fill nl-green nw-ringing" aria-label={`${r.name} is calling`} data-ringing={r.id}>
      <p className="nw-mini">Ringing now, <span aria-hidden="true">{Math.floor(secs / 60)}:{String(secs % 60).padStart(2, '0')}</span></p>
      <h2>{r.name}</h2><p className="nw-ringing-f">{facts || r.line}</p>
      <div className="nw-ringing-b"><span className="nw-sound" aria-hidden="true">{BARS.map((h, i) => <i key={i} className={i <= 6 + (secs % 40) ? 'is-past' : ''} style={{ '--h': `${h}px`, '--i': i % 9 }} />)}</span><Btn className="is-lg" to={`/leads/${r.id}`}>See who it is</Btn></div>
      <p className="nw-ringing-h">Answer on your phone.</p>
    </section>
  )
}
