import { isNativeApp } from './native'

// P1020 — the loading screen's one overlay (components/shared/Loader.jsx renders it; the look is in index.html).
export const WAIT_MS = 300
const OUT_MS = 220
const GRACE_MS = 60
const PHONE_Q = '(max-width: 767.98px)'

// The mark (P1167: the clean one, src/lib/brandMark.js). The boot copy in index.html must match (components/shared/loader.test.js).
// The wing is painted first: its end sits under the big piece, so it can flap without ever showing over it.
export const MARK_BODY = 'M52 353 C150.6 256.8 210 129 255.3 1 C255 77.8 250.8 154.5 247.2 231.2 L290.4 252.3 Z'
export const MARK_WING = 'M72 296 C77.3 228.3 45.9 162.9 1.1 113.8 L186 197 L166 218.3 Z'
const INNER = `<svg viewBox="0 0 291.4 354" aria-hidden="true"><path class="olw" d="${MARK_WING}"/><path class="olb" d="${MARK_BODY}"/></svg>`
  + '<div class="ol-track" aria-hidden="true"><i></i></div><div class="ol-word">Loading</div>'

export const isPhone = () => {
  try { return isNativeApp() || !!window.matchMedia?.(PHONE_Q).matches } catch { return false }
}

// Every overlay runs its loops on the page clock, so one that takes over (or the boot copy) never jumps a beat.
const clock = el => el.style.setProperty('--ol-t', `-${(performance.now() / 1000).toFixed(3)}s`)

let spare = null // an overlay whose owner just left: fading out (or still waiting), ready to be taken over

function show(h) {
  h.shown = true
  h.el.classList.remove('is-out')
  h.el.classList.add('is-on')
}

function wait(h, ms) {
  clearTimeout(h.wait)
  h.wait = setTimeout(() => { if (!h.gone) show(h) }, Math.max(0, ms))
}

function drop(h) {
  clearTimeout(h.wait); clearTimeout(h.release)
  h.el.remove()
  if (spare === h) spare = null
}

export function acquire() {
  if (spare) {
    const h = spare
    spare = null
    clearTimeout(h.release)
    h.gone = false
    if (h.shown) show(h)
    return h
  }
  const el = document.createElement('div')
  el.className = 'ol'
  el.setAttribute('role', 'status')
  el.setAttribute('aria-live', 'polite')
  el.setAttribute('aria-label', 'Loading')
  el.innerHTML = INNER
  clock(el)
  document.body.appendChild(el)
  const h = { el, shown: false, gone: false, wait: 0, release: 0 }
  wait(h, WAIT_MS)
  return h
}

export function release(h) {
  if (spare && spare !== h) drop(spare)
  h.gone = true
  spare = h
  if (h.shown) {
    h.el.classList.remove('is-on')
    h.el.classList.add('is-out')
  }
  h.release = setTimeout(() => drop(h), h.shown ? OUT_MS : GRACE_MS)
}

// The overlay index.html painted before this bundle ran (#ol-boot). main.jsx hands it over before React renders, so
// the first <Loader /> takes it over; if none mounts, it fades out (or simply goes, if it never showed).
export function adoptBoot() {
  const el = typeof document !== 'undefined' && document.getElementById('ol-boot')
  if (!el) return
  el.removeAttribute('id')
  el.classList.remove('ol-boot')
  clock(el)
  document.body.appendChild(el)
  const h = { el, shown: false, gone: false, wait: 0, release: 0 }
  const since = performance.now()
  if (since >= WAIT_MS) show(h)
  else wait(h, WAIT_MS - since)
  spare = h
  // React's first commit lands within a frame or two; give it that long to take the overlay over.
  const later = () => { if (spare === h) release(h) }
  h.release = setTimeout(later, 250)
}

// P1026 — one loader until the page is ready. The first time a portal opens, the loading screen covers the whole window
// and the shell stays hidden behind it (html.ol-hold, index.html) until the shell AND its first data are in, then the whole
// page comes up at once. After that, a slow page keeps the current page on screen under a slim teal line at the top of
// the window, and only past SLOW_MS falls back to the full-screen loader. Never a box inside the page.
export const SLOW_MS = 2000
let booted = false
export const isBooted = () => booted
export const markBooted = () => { booted = true }
export const resetBooted = () => { booted = false }

// Hides the app behind the loading screen (not the overlay itself, which sits outside #root) while a hold is up.
export function hold(on) {
  try { document.documentElement.classList.toggle('ol-hold', on) } catch { /* no document */ }
}
