import { useLayoutEffect, useRef, useState } from 'react'
import { acquire, release, isPhone, hold, startWait, endWait, GIVE_UP_MS, MARK_BODY, MARK_WING } from '../../lib/loader'
import { PageError } from './PageError'

// P1020 — the one loading screen (Brayden's approved mockups, obsidian-mind/media/loader/). Desktop: the portal's soft
// blue-to-beige background, the logo in its real colours (big piece navy, wing teal), the wing lifting and settling on a
// 1.6 s loop, a slim teal line sliding underneath, a soft "Loading". Phone (the app, or under 768 px) and a dark desktop:
// a dark background, big piece teal, wing white, no word on the phone. The look lives in index.html (<style id="ol-css">)
// so the very first paint, before this bundle, can show it too (#ol-boot).
//
// One overlay, many owners. It only shows once loading has taken 300 ms, so fast pages never flash it, and fades out
// when ready. A loader that mounts right as another unmounts (sign-in check -> shell code -> page data) takes over the
// same overlay, so a chain of loads reads as one, and the 300 ms counts from the first.
//
// P1026: it always covers the whole window, never a box inside the page. `hold` also hides the app behind it
// (html.ol-hold) so the header and menus never show with an empty body: the whole page comes up at once.
export function Loader({ hold: covers = false }) {
  useLayoutEffect(() => {
    const h = acquire()
    h.el.classList.toggle('ol-phone', isPhone())
    if (covers) hold(true)
    return () => {
      if (covers) hold(false)
      release(h)
    }
  }, [covers])
  return null
}

// P1236: waiting inside an open portal. The menus and the page title stay; the same mark (lib/loader.js MARK_*) sits in the
// middle of the space that is still empty: no overlay, no box, no word on screen (screen readers hear "Loading").
//   size="page"  the whole page: the middle of the open area, between the page title and the bottom of the screen
//   size="part"  one tab, card or drawer: smaller, in the middle of that space, whose height is held (h) so nothing jumps
// It shows after 300 ms, fades out as the content comes in, and only one moves on screen at a time (lib/loader.js pick).
// After about ten seconds it becomes "We couldn't load this page" with Try again (onRetry; without one, a reload).
export function LogoWait({ size = 'part', h, onRetry }) {
  const page = size === 'page'
  const ref = useRef(null)
  const [stuck, setStuck] = useState(false)
  useLayoutEffect(() => {
    const el = ref.current
    if (stuck || !el) return undefined
    const w = startWait(el, page)
    const fit = () => {
      const bar = document.querySelector('.ma-tabbar:not(.is-hidden)')?.offsetHeight || 0
      const open = Math.max(220, window.innerHeight - Math.max(0, el.getBoundingClientRect().top) - bar)
      el.style.setProperty('--lw-h', `${Math.max(200, Math.round(open - 90))}px`)
      el.style.setProperty('--lw-c', `${Math.round(open / 2)}px`)
    }
    if (page) { fit(); window.addEventListener('resize', fit) }
    const t = setTimeout(() => setStuck(true), Math.max(0, GIVE_UP_MS - (performance.now() - w.since)))
    return () => { clearTimeout(t); window.removeEventListener('resize', fit); endWait(w) }
  }, [page, stuck])
  if (stuck) return <PageError part={!page} onRetry={() => { if (onRetry) { setStuck(false); onRetry() } else window.location.reload() }} />
  return (
    <div ref={ref} className={`lw is-${page ? 'page' : 'part'}`} style={!page && h ? { '--lw-h': `${h}px` } : undefined} role="status" aria-live="polite">
      <span className="lw-mark" aria-hidden="true">
        <svg viewBox="0 0 291.4 354"><path className="olb" d={MARK_BODY} /><path className="olw" d={MARK_WING} /></svg>
        <span className="ol-track"><i /></span>
      </span>
      <span className="lw-soft" aria-hidden="true"><i /><i /><i /></span>
      <span className="lw-sr">Loading</span>
    </div>
  )
}
export const PageWait = ({ onRetry }) => <LogoWait size="page" onRetry={onRetry} />

// One number or one short line that isn't in yet: a soft, still bar where it will be. No logo, no word on screen.
export const SoftLine = ({ w = 90 }) => <span className="lw-line" style={{ width: w }} role="status"><span className="lw-sr">Loading</span></span>
