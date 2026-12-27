import { useEffect, useRef } from 'react'
import { sure } from '../../lib/licensed1278'
import './licensed.css'

// P1278 — "You're licensed, right?" Their own answer, said back once. Ask with useSure.
// Tapping twice on Create account must not answer this too: it takes nothing in its first moment, and nothing in it is picked when it opens.
const MOMENT = 400
export function Sure({ yes, onEnd }) {
  const box = useRef(null), title = useRef(null), from = useRef(0), w = sure(yes)
  useEffect(() => {
    const el = box.current
    from.current = performance.now()
    if (el.showModal) el.showModal(); else el.setAttribute('open', '')   // an old web view: it still covers the page
    title.current.focus()
    return () => el.close?.()
  }, [])
  const end = v => { if (performance.now() - from.current >= MOMENT) onEnd(v) }
  return (
    <dialog ref={box} className="lc-sure" aria-labelledby="lc-q" onCancel={e => { e.preventDefault(); onEnd(false) }} data-licensed-sure>
      <div>
        <b id="lc-q" className="lc-q" ref={title} tabIndex={-1}>{w.title}</b>
        <button type="button" className="sx-btn" onClick={() => end(true)} data-sure="yes">{w.go}</button>
        <button type="button" className="sx-btn sx-btn--ghost" onClick={() => end(false)} data-sure="back">Go back</button>
      </div>
    </dialog>
  )
}
