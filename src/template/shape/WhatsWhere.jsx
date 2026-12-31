import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Check, X } from 'lucide-react'
import { LOOK, PEOPLE, personAt } from './look'
import { seek } from './seek'
import { LOST } from './placesLost'
import { NUMBERS } from './numbers'
import { PLACES, hrefOf, lineAt, waysOf } from './places'

// P1296 — What's where: everything today's portal has, page by page, and where it is in the new one. It isn't part of the design, it's Brayden's
// map of it. Today opens the thing in the old one, New in the new one, and both put a ring around it (seek.js). A line is red when the script that
// opens every link (scripts/p1296/where.mjs) couldn't find it.
const KIND = { move: 'Moved', join: 'Joined', hide: 'Hidden', new: 'New' }
export default function WhatsWhere({ find }) {
  const [open, setOpen] = useState(false), [hit, setHit] = useState(null), who = personAt(window.location.pathname.replace(/^\/template/, '') || '/', window.location.search)
  useEffect(() => {
    if (!find) return undefined
    let off = false; const phone = window.innerWidth < 768, l = lineAt(find), way = l && waysOf(l)[LOOK]
    if (!way) return undefined
    // The page is told what's being looked for once. Going on from here is the page as it always is.
    seek(way, phone).then(r => { if (off) return; setHit({ ...r, what: l.what }); document.documentElement.dataset.found = r.el ? 'yes' : `no: ${r.lost}` })
    return () => { off = true }
  }, [find])
  return <>
    <button type="button" className="st96-b" aria-haspopup="dialog" aria-expanded={open} onClick={() => setOpen(true)} data-whats-where>What’s where</button>
    {hit?.el && <Ring el={hit.el} onGone={() => setHit(null)} />}
    {hit?.lost && createPortal(<p className="st96 st96-lost" role="status">Couldn’t find “{hit.what}” here.<button type="button" onClick={() => setHit(null)}>OK</button></p>, document.body)}
    {open && createPortal(<Map who={who} find={find} onClose={() => setOpen(false)} />, document.body)}
  </>
}

// A ring around the thing. It follows it while the page scrolls and goes at the first tap.
function Ring({ el, onGone }) {
  const ref = useRef(null)
  useLayoutEffect(() => {
    let f; const go = () => { if (!el.isConnected) return onGone(); const r = el.getBoundingClientRect(), s = ref.current?.style; if (s) { s.transform = `translate(${r.left - 6}px, ${r.top - 6}px)`; s.width = `${r.width + 12}px`; s.height = `${r.height + 12}px` } f = requestAnimationFrame(go) }
    go(); return () => cancelAnimationFrame(f)
  }, [el, onGone])
  useEffect(() => { const t = setTimeout(() => window.addEventListener('pointerdown', onGone, { once: true }), 300); return () => { clearTimeout(t); window.removeEventListener('pointerdown', onGone) } }, [onGone])
  return createPortal(<i className="st96 st96-ring" ref={ref} aria-hidden="true" data-around />, document.body)
}

function Map({ who, find, onClose }) {
  const box = useRef(null), W = { agent: 'A', new: 'A', leader: 'L', recruit: 'R' }[who], phone = window.innerWidth < 768, on = phone ? 'P' : 'D'
  const mine = PLACES.filter(l => l.who.includes(W) && l.on.includes(on)), later = mine.filter(l => l.later), since = mine.filter(l => l.since && !l.later), rest = mine.filter(l => !l.later && !l.since)
  const went = rest.filter(l => l.kind !== 'keep' && l.kind !== 'new'), fresh = rest.filter(l => l.kind === 'new'), same = rest.filter(l => l.kind === 'keep'), pages = [...new Set(same.map(l => l.page))]
  useEffect(() => { const key = e => { if (e.key === 'Escape') onClose() }; window.addEventListener('keydown', key); box.current?.querySelector('.is-here')?.scrollIntoView({ block: 'center' }); box.current?.focus(); return () => window.removeEventListener('keydown', key) }, [onClose])
  const list = (l, said = false) => <ul>{l.map(x => <Line key={x.id} l={x} who={who} said={said} here={x.id === find} red={LOST.includes(`${x.id} ${W}${on}`)} />)}</ul>
  return (
    <div className="st96 st96-map" role="dialog" aria-modal="true" aria-label="What’s where">
      <button type="button" className="st96-scrim" aria-label="Close" tabIndex={-1} onClick={onClose} />
      <section ref={box} tabIndex={-1}>
        <header><h2>What’s where</h2><button type="button" className="st96-x" aria-label="Close" onClick={onClose}><X size={20} aria-hidden="true" /></button>
          <p>Everything {PEOPLE.find(p => p.key === who).label === 'Recruit' ? 'a recruit' : who === 'leader' ? 'a Team Leader' : 'an agent'} has today{phone ? ', on a phone' : ''}. Today opens it in the old one, New in the new one, with a ring around it.</p></header>
        {since.length > 0 && <><h3>Somewhere else than last time <small>{since.length}</small></h3>{list(since, true)}</>}
        {went.length > 0 && <><h3>Moved, joined or hidden <small>{went.length}</small></h3>{list(went, true)}</>}
        {fresh.length > 0 && <><h3>Only in the new one <small>{fresh.length}</small></h3>{list(fresh)}</>}
        {pages.map(p => <div key={p}><h3>{p} <small>{same.filter(l => l.page === p).length}</small></h3>{list(same.filter(l => l.page === p))}</div>)}
        {later.length > 0 && <><h3>Servicing <small>{later.length}</small></h3><p>Hidden until there are VAs. One switch brings all of it back.</p>{list(later)}</>}
        {who !== 'recruit' && <><h3>The numbers <small>{NUMBERS.length}</small></h3><p>What the real portal has today, and where the rest could come from.</p>
          <ul>{NUMBERS.map(n => <li key={n.what} className="st96-n"><span><b>{n.what}</b><small>{n.has ? n.from : `Not there yet. ${n.from}`}</small></span><em className={n.has ? 'is-ok' : 'is-not'}>{n.has ? <><Check size={14} aria-hidden="true" />Has it</> : 'Missing'}</em></li>)}</ul></>}
      </section>
    </div>
  )
}
function Line({ l, who, said, here, red }) {
  const w = waysOf(l)
  return <li className={`${red ? 'is-red' : ''}${here ? ' is-here' : ''}`} data-line={l.id}><span><b>{l.what}</b><small>{said && <u>{[KIND[l.kind], l.page].filter(Boolean).join(', ')}</u>}{l.home}{red && ' Not found.'}</small></span>
    <nav>{w.old && <a href={hrefOf(l, 'old', who)} data-go-old>Today</a>}{w.new && <a href={hrefOf(l, 'new', who)} data-go-new>New</a>}</nav></li>
}
