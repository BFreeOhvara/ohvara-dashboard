import { useCallback, useEffect, useRef, useState } from 'react'
import { wig } from '../motion'

// P1293 — on a computer, pointing at + (or at their picture) opens its menu, so everything in it is one click from any page. A click keeps it
// open. A pointer that was already there when the page came up opens nothing until it moves. Touch and keys work the way they always do.
// const h = useHoverMenu({ show, hide }); {...h.over('create', 'right')} · h.on · h.keep()
const WAIT = 140, GRACE = 240, NEAR = 16
const inside = (r, e) => e.clientX >= r.left - NEAR && e.clientX <= r.right + NEAR && e.clientY >= r.top - NEAR && e.clientY <= r.bottom + NEAR
export function useHoverMenu({ show, hide }) {
  const [at, setAt] = useState(null), timer = useRef(0), came = useRef(false)
  const keep = useCallback(() => { came.current = false; clearTimeout(timer.current); setAt(null) }, [])
  const over = (key, side) => ({
    ...wig,
    onPointerEnter: e => { came.current = e.pointerType === 'mouse' },
    onPointerMove: e => { wig.onPointerMove(e); if (!came.current) return; came.current = false; const el = e.currentTarget; clearTimeout(timer.current); timer.current = setTimeout(() => { setAt(el); show(key, side, el) }, WAIT) },
    onPointerLeave: e => { wig.onPointerLeave(e); came.current = false; clearTimeout(timer.current) },
  })
  useEffect(() => {
    if (!at) return undefined
    let out = 0
    const near = e => { const menu = document.querySelector('.nw-menu'); return inside(at.getBoundingClientRect(), e) || (menu && inside(menu.getBoundingClientRect(), e)) }
    const away = () => { setAt(null); hide() }
    const move = e => { if (near(e)) { clearTimeout(out); out = 0 } else if (!out) out = setTimeout(away, GRACE) }
    const down = e => { if (!near(e)) away() }
    window.addEventListener('pointermove', move); window.addEventListener('pointerdown', down, true)
    return () => { clearTimeout(out); window.removeEventListener('pointermove', move); window.removeEventListener('pointerdown', down, true) }
  }, [at, hide])
  useEffect(() => () => clearTimeout(timer.current), [])
  return { over, on: !!at, keep }
}
