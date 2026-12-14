// P1171 — search's "On this page" rows: once the page is up, scroll the card into view and light it up for a moment
// (find1171.css .ov-found). Works the same in every shell: it waits for the address to arrive and for the card to be
// drawn (pages load and play in), never picks a card on the page that is leaving, and gives up quietly after 5 s.
import { still } from './motion'

let timer = null
const pathOf = to => String(to || '').split(/[?#]/)[0]
const clean = p => p.replace(/(.)\/+$/, '$1') // a trailing slash off
// An address without the sample mounts' prefix (/template, /preview): the page's and the link's read the same.
// (the root reads as empty either way)
const plain = p => { const x = clean(String(p).replace(/^\/(template|preview)(?=\/|$)/, '')); return x.length > 1 ? x : '' }
const here = () => plain(window.location.pathname)

export function jumpTo(selector, to) {
  if (typeof window === 'undefined' || !selector) return
  clearInterval(timer)
  const want = to ? plain(pathOf(to)) : null
  const t0 = Date.now()
  timer = setInterval(() => {
    if (Date.now() - t0 > 5000) { clearInterval(timer); return }
    if (want !== null && here() !== want) return
    let el = null
    try { el = [...document.querySelectorAll(selector)].find(e => !e.closest('.is-leaving') && e.getClientRects().length) } catch { clearInterval(timer); return }
    if (!el) return
    clearInterval(timer)
    el.scrollIntoView({ block: 'center', behavior: still() ? 'auto' : 'smooth' })
    // The page may still be playing in (cards rise, a chart grows), or a busy tab may not have finished the smooth
    // scroll: if the card still isn't in view by then, put it there at once.
    setTimeout(() => {
      const r = el.getBoundingClientRect()
      if (r.top < 0 || r.top > window.innerHeight * 0.6) el.scrollIntoView({ block: 'center', behavior: 'auto' })
    }, 800)
    el.classList.remove('ov-found', 'ov-found-fade')
    void el.offsetWidth
    el.classList.add('ov-found')
    setTimeout(() => el.classList.add('ov-found-fade'), 1700)
    setTimeout(() => el.classList.remove('ov-found', 'ov-found-fade'), 2600)
  }, 80)
}
