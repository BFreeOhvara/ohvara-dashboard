import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { useLocation, useNavigationType } from 'react-router-dom'
import { still } from '../motion'

// P1298 — how the new look moves. A page opened from the menu (or a link to it): the old one leaves to the left, the new one is laid down piece by
// piece, its title rises, its bars grow. Back brings a page back where they were, with one short fade. A tab, a day or a filter is one short fade
// too (fadeIn). Only move and fade, everything can be clicked from the first moment, and all of it lies still within 0.8 s. "Less motion" on their
// device turns it all off. Numbers count up once per visit (Count in ui.jsx).
const EASE = 'cubic-bezier(.2, .85, .25, 1)', LEAVE = 170, LAY = 600, ALL = 800, STEP = 55
const seen = e => { const r = e.getBoundingClientRect(); return r.width > 0 && r.top < window.innerHeight }
// What's laid down: everything on the page, one by one. A row of cards ([data-pieces]) counts as its cards; the name of the page has its own way in.
const open = e => [...e.children].flatMap(x => (x.matches('[data-pieces]') ? open(x) : x.matches('.nw-head') ? [...x.querySelectorAll('.nw-tools, .nw-title > p')] : [x]))

const running = []
const stop = () => running.splice(0).forEach(a => { try { a.finish() } catch { /* it's gone with its page */ } })
export function lay(root) {
  stop()
  if (!root || still() || document.hidden) return
  const page = root.querySelector('[data-lay]'); if (!page) return
  const add = (e, frames, o) => running.push(e.animate(frames, { fill: 'backwards', easing: EASE, ...o }))
  const parts = open(page).filter(seen), step = Math.min(STEP, (ALL - LAY - 10) / Math.max(1, parts.length - 1))
  parts.forEach((e, i) => add(e, [{ opacity: 0, transform: 'translateY(30px) rotate(.8deg) scale(.985)' }, { opacity: 1, transform: 'none' }], { duration: LAY, delay: 10 + i * step }))
  root.querySelectorAll('[data-word]').forEach((e, i) => add(e, [{ transform: 'translateY(110%)' }, { transform: 'none' }], { duration: 520, delay: Math.min(i, 5) * 50 }))
  const bars = [...root.querySelectorAll('[data-grow], [data-wide]')].filter(seen), gap = Math.min(40, 180 / Math.max(1, bars.length))
  bars.forEach((e, i) => add(e, [{ transform: e.matches('[data-grow]') ? 'scaleY(0)' : 'scaleX(0)' }, { transform: 'none' }], { duration: 520, delay: 90 + i * gap }))
  setTimeout(stop, ALL + 40)   // a browser that doesn't run them shows the page all the same
}
export const fadeIn = e => { if (e && !still()) e.animate([{ opacity: 0.15 }, { opacity: 1 }], { duration: 160, easing: 'ease-out' }) }

// The page on the sheet: which one shows, and whether it's on its way out. kept: how far down each address was, for Back. at: the address the page
// on the sheet goes by. The one leaving keeps its own, or it would show the next page's tab for a moment.
const kept = new Map(), put = (e, y) => { e.scrollTop = y }
export function usePage(key, el, box) {
  const loc = useLocation(), how = useNavigationType(), [was, setWas] = useState({ key, el, loc, how }), first = useRef(true), leaving = was.key !== key && how !== 'POP' && !still()
  if (!leaving && (was.el !== el || was.loc !== loc)) setWas({ key, el, loc, how })
  useEffect(() => { if (!leaving) return undefined; const t = setTimeout(() => setWas({ key, el, loc, how }), LEAVE); return () => clearTimeout(t) }, [leaving, key]) // eslint-disable-line react-hooks/exhaustive-deps
  const now = leaving ? was : { key, el, loc, how }
  useLayoutEffect(() => {
    const e = box.current; if (!e) return
    if (how === 'POP' && !first.current) { stop(); put(e, kept.get(loc.key) || 0); fadeIn(e.querySelector('main')) } else { put(e, 0); lay(e) }
    first.current = false
  }, [now.key]) // eslint-disable-line react-hooks/exhaustive-deps
  const onScroll = e => { if (!leaving && e.target === box.current) kept.set(loc.key, e.target.scrollTop) }
  return { ...now, leaving, onScroll }
}
