import { useEffect, useRef, useState } from 'react'
import { ChevronDown, ChevronRight, Sparkles } from 'lucide-react'
import { TEAM } from '../hooks/teamReal'
import { SoftLine } from '../components/shared/Loader'
import { Chip } from '../template/kit'
import { WHATS_NEW, closedAt, dayWord, newLine, newSince, setClosed, startLook, whoHas } from '../lib/whatsNew1285.js'
import './whatsNew1285.css'

// P1285 — What's new, on top of Our team: what went live since his last visit, who has it, and the sample page that shows it. The words are
// lib/whatsNew1285.js; who has each thing is read from the real switches every time, never typed in.

// They saw it: only once the card has really been on the screen for a moment. "New" stays put for the rest of that day (the server's rule).
function useSeen(box, real) {
  useEffect(() => {
    if (!real || !box.current || typeof IntersectionObserver === 'undefined') return undefined
    let t = null
    const io = new IntersectionObserver(([e]) => {
      clearTimeout(t)
      if (e.isIntersecting) t = setTimeout(() => { if (!document.hidden) { io.disconnect(); TEAM.whatsNew.seen().catch(() => {}) } }, 1500)
    }, { threshold: 0.5 })
    io.observe(box.current)
    return () => { clearTimeout(t); io.disconnect() }
  }, [box, real])
}

// Until the list is read (or when it can't be), the same one line, so nothing under it jumps.
export function WhatsNewWait({ phone = false, error, onRetry }) {
  return (
    <section className={`fx-tile w85${phone ? ' is-phone' : ''}`} data-whats-new="wait">
      <h2 className="w85-h"><span className="w85-one"><Sparkles size={18} aria-hidden="true" /><span>What’s new</span>
        {error ? <><small>Didn’t load</small><button type="button" className="fx-pillbtn" onClick={onRetry}>Try again</button></> : <SoftLine w={130} />}</span></h2>
    </section>
  )
}

export function WhatsNew({ data, real, phone = false }) {
  const [now] = useState(() => new Date())
  const fresh = newSince(data.since), few = phone ? 3 : 5, newest = WHATS_NEW[0]?.id
  const [open, setOpen] = useState(() => fresh.length > 0 && closedAt() !== newest), [all, setAll] = useState(false)
  const head = useRef(null)
  useSeen(head, real)
  const flip = () => { setClosed(open ? newest : null); setOpen(!open); setAll(false) }
  const isNew = new Set(fresh.map(r => r.id)), short = (fresh.length ? fresh : WHATS_NEW).slice(0, few), rows = all ? WHATS_NEW : short
  return (
    <section className={`fx-tile w85${phone ? ' is-phone' : ''}`} aria-labelledby="w85-h" data-whats-new={fresh.length} data-open={open || undefined}>
      <h2 className="w85-h" ref={head}><button type="button" aria-expanded={open} aria-controls="w85-l" onClick={flip} data-whats-new-flip>
        <Sparkles size={18} aria-hidden="true" /><span id="w85-h">What’s new</span><small>{newLine(fresh.length, data.since, now)}</small><ChevronDown size={18} aria-hidden="true" /></button></h2>
      {open && <ul className="w85-l" id="w85-l">{rows.map(r => <Row key={r.id} r={r} who={whoHas(r, data)} day={dayWord(r.at, now)} fresh={isNew.has(r.id)} />)}</ul>}
      {open && WHATS_NEW.length > short.length && <button type="button" className="w85-all" onClick={() => setAll(!all)} data-whats-new-all>{all ? 'Show less' : `Show all ${WHATS_NEW.length}`}</button>}
    </section>
  )
}

function Row({ r, who, day, fresh }) {
  const tone = n => (who.all ? 'green' : n === 'Test team' ? 'mute' : 'blue')
  return (
    <li><a className="w85-r" href={`/template${r.to}`} onClick={() => startLook(`${window.location.pathname}${window.location.search}`, r)} data-new-row={r.id}>
      <span className="w85-t"><b>{fresh && <i className="w85-dot" role="img" aria-label="New" />}{r.name}</b><span>{r.text}</span></span>
      <span className="w85-w" data-who>{who.names.length ? who.names.map(n => <Chip key={n} tone={tone(n)}>{n}</Chip>) : <Chip tone="mute">Nobody yet</Chip>}</span>
      <time dateTime={r.at}>{day}</time><ChevronRight size={17} aria-hidden="true" /></a></li>
  )
}
