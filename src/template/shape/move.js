import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { useLocation, useNavigationType } from 'react-router-dom'
import { still } from '../motion'

// P1302 — how the new look moves. A page opened from the menu (or a link to it): its title lifts off and its boxes fold away one after the other, in a
// quarter of a second. Then the next title rolls in letter by letter, its boxes are dealt from left to right, the rows follow and the bars grow, and all of
// it lies still 0.7 s later, also under a long title. Nothing tilts. Back brings a page back where they were, with one short fade. A tab, a number or a
// filter only moves the rows (turn). Only move, fade and clip, and everything can be clicked from the first moment. "Less motion" on their device turns it
// all off. Numbers count up once per visit (Count in ui.jsx).
const EASE = 'cubic-bezier(.16, 1, .3, 1)', LEAVE = 250, ALL = 700, DEAL = 480
const seen = e => { const r = e.getBoundingClientRect(); return r.width > 0 && r.top < window.innerHeight }
// What's dealt: everything on the page, one by one. A row of boxes ([data-pieces]) counts as its boxes; the name of the page has its own way in.
const open = e => [...e.children].flatMap(x => (x.matches('[data-pieces]') ? open(x) : x.matches('.nw-head') ? [] : [x]))
const ROWS = '.nw-rows > *'

const running = []
const stop = () => running.splice(0).forEach(a => { try { a.finish() } catch { /* it's gone with its page */ } })
const add = (e, frames, o) => running.push(e.animate(frames, { fill: 'backwards', easing: EASE, ...o }))
// One after the other, the last one starting no later than `most` ms after the first.
const each = (list, most, step, fn) => { const gap = Math.min(step, most / Math.max(1, list.length - 1)); list.forEach((e, i) => fn(e, i * gap)) }
export function lay(root) {
  stop()
  if (!root || still() || document.hidden) return
  const page = root.querySelector('[data-lay]'); if (!page) return
  each([...root.querySelectorAll('[data-letter]')], 250, 17, (e, d) => add(e, [{ transform: 'translateY(112%)' }, { transform: 'none' }], { duration: 430, delay: 10 + d }))
  each([...page.querySelectorAll('.nw-head :is(.nw-tools, .nw-title > :not(h1)), .nw-h1 > small')], 60, 30, (e, d) => add(e, [{ opacity: 0 }, { opacity: 1 }], { duration: 360, delay: 110 + d }))
  each(open(page).filter(seen), 190, 52, (e, d) => add(e, [{ opacity: 0, transform: 'translate(26px, 8px) scale(.975)' }, { opacity: 1, transform: 'none' }], { duration: DEAL, delay: 20 + d }))
  each([...page.querySelectorAll(ROWS)].filter(seen), 200, 28, (e, d) => add(e, [{ opacity: 0, transform: 'translateX(14px)' }, { opacity: 1, transform: 'none' }], { duration: 360, delay: 130 + d }))
  each([...root.querySelectorAll('[data-grow], [data-wide]')].filter(seen), 130, 30, (e, d) => add(e, [{ transform: e.matches('[data-grow]') ? 'scaleY(0)' : 'scaleX(0)' }, { transform: 'none' }], { duration: 410, delay: 150 + d }))
  setTimeout(stop, ALL + 30)   // a browser that doesn't run them shows the page all the same
}
// The page that goes. Hands back how to undo it: somebody who turns around before it's gone gets the same page back, whole.
function fold(root) {
  stop()
  const page = root?.querySelector('[data-lay]'), all = []; if (!page) return undefined
  const go = (e, to, o) => all.push(e.animate([{}, to], { fill: 'forwards', easing: 'ease-in', ...o }))
  go(page, { transform: 'translateX(-20px)' }, { duration: LEAVE, easing: 'cubic-bezier(.5, 0, .75, 0)' })
  const head = page.querySelector('.nw-head'); if (head) go(head, { opacity: 0, transform: 'translateY(-8px)' }, { duration: 170 })
  each(open(page).filter(seen), 80, 14, (e, d) => go(e, { opacity: 0, transform: 'translateY(9px) scale(.98)' }, { duration: 165, delay: d }))
  return () => all.forEach(a => a.cancel())
}
export const fadeIn = e => { if (e && !still()) e.animate([{ opacity: 0.15 }, { opacity: 1 }], { duration: 160, easing: 'ease-out' }) }
// Another tab, number or filter: only the rows come in again. A page without rows gets one short fade.
export function turn(e) {
  if (!e || still()) return
  const rows = [...e.querySelectorAll(ROWS)].filter(seen)
  if (!rows.length) { fadeIn(e); return }
  each(rows, 220, 26, (x, d) => x.animate([{ opacity: 0, transform: 'translateX(14px)' }, { opacity: 1, transform: 'none' }], { duration: 380, delay: d, easing: EASE, fill: 'backwards' }))
}

// The page on the sheet: which one shows, and whether it's on its way out. kept: how far down each address was, for Back. at: the address the page
// on the sheet goes by. The one leaving keeps its own, or it would show the next page's tab for a moment.
const kept = new Map(), put = (e, y) => { e.scrollTop = y }
export function usePage(key, el, box) {
  const loc = useLocation(), how = useNavigationType(), [was, setWas] = useState({ key, el, loc, how }), first = useRef(true), leaving = was.key !== key && how !== 'POP' && !still()
  if (!leaving && (was.el !== el || was.loc !== loc)) setWas({ key, el, loc, how })
  useEffect(() => { if (!leaving) return undefined; const t = setTimeout(() => setWas({ key, el, loc, how }), LEAVE); return () => clearTimeout(t) }, [leaving, key]) // eslint-disable-line react-hooks/exhaustive-deps
  useLayoutEffect(() => (leaving ? fold(box.current) : undefined), [leaving]) // eslint-disable-line react-hooks/exhaustive-deps
  const now = leaving ? was : { key, el, loc, how }
  useLayoutEffect(() => {
    const e = box.current; if (!e) return
    if (how === 'POP' && !first.current) { stop(); put(e, kept.get(loc.key) || 0); fadeIn(e.querySelector('main')) } else { put(e, 0); lay(e) }
    first.current = false
  }, [now.key]) // eslint-disable-line react-hooks/exhaustive-deps
  const onScroll = e => { if (!leaving && e.target === box.current) kept.set(loc.key, e.target.scrollTop) }
  return { ...now, leaving, onScroll }
}
