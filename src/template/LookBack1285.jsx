import { useEffect, useState } from 'react'
import { ArrowLeft } from 'lucide-react'
import { endLook, readLook } from '../lib/whatsNew1285.js'
import './lookBack1285.css'

// P1285 — Brayden opened this sample page from What's new (Admin › Agents › Our team): one line on top, with the way back. It's part of
// the page, so it never lies over a list. Nobody else gets it: the way back waits in the tab he came from.

// The thing the row is about, by the words it starts with (the row's `see`), when it's further down the page.
const spot = words => {
  const el = [...document.querySelectorAll('h2, h3, b, button, small, span, p')].find(e => e.textContent.trim().startsWith(words) && e.getClientRects().length && !e.closest('.l85, nav'))
  return el && (el.closest('button, article, li, .j32-card, .ma-card') || el)
}
// Brings it into view once, as soon as the page shows it, and rings it for a moment. Scrolling by hand first stops it.
function useSpot(words) {
  useEffect(() => {
    if (!words) return
    let el = null, tries = 0, off = null
    const stop = () => { clearInterval(look); clearTimeout(off); el?.classList.remove('l85-see') }
    const look = setInterval(() => {
      el = spot(words)
      if (!el && ++tries < 40) return
      clearInterval(look)
      if (!el) return
      const r = el.getBoundingClientRect()
      if (r.top < 60 || r.bottom > window.innerHeight - 90) el.scrollIntoView({ block: 'center' })
      el.classList.add('l85-see'); off = setTimeout(() => el.classList.remove('l85-see'), 2600)
    }, 150)
    const hand = () => clearInterval(look)
    window.addEventListener('wheel', hand, { passive: true, once: true }); window.addEventListener('touchmove', hand, { passive: true, once: true })
    return () => { stop(); window.removeEventListener('wheel', hand); window.removeEventListener('touchmove', hand) }
  }, [words])
}

export default function LookBack() {
  const [look] = useState(readLook)
  useSpot(look?.see)
  if (!look) return null
  return (
    <nav className="l85" aria-label="Back to Our team" data-look-back>
      <a href={look.back} onClick={endLook}><ArrowLeft size={16} aria-hidden="true" />Back to Our team</a><small>Sample information</small>
    </nav>
  )
}
