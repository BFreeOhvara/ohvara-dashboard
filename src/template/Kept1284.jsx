import { useEffect, useRef } from 'react'

// P1284 — a tap often takes away the very button it was on: a question that's answered, "Turn off", a product that's picked. The keyboard was
// left nowhere then, at the top of the page. A box that's Kept puts it on what came instead (data-next), or on the closest part that's still
// there. The same after a window that opened from it closes. A mouse or a finger sees nothing of it.
const PARTS = '.p43-deal, .p43-box, .p43-from, .p43-list, .p43-top, section'
export function Kept(props) {
  const box = useRef(null)
  useEffect(() => {
    const root = box.current; let last = null, away = null, homes = []
    const lost = () => !document.activeElement || document.activeElement === document.body
    const go = x => { if (!x.matches('a, button, input, select, textarea, [tabindex]')) x.tabIndex = -1; x.focus({ preventScroll: true }) }
    const home = () => homes.find(x => x.isConnected) || root
    const came = e => { last = e.target; away = null; homes = []; for (let x = last.parentElement?.closest(PARTS); x && root.contains(x); x = x.parentElement?.closest(PARTS)) homes.push(x) }
    const left = e => {
      const was = last, layer = e.relatedTarget?.closest?.('.tp-layer')
      if (layer && !layer.contains(root)) away = was                                                          // a window opened over it
      setTimeout(() => { if (last === was && was?.isConnected && !was.disabled) last = null }, 0)             // they went somewhere else themselves
    }
    const moved = list => {
      if (!last || !lost()) return
      if (last.isConnected) { if (!last.disabled) go(last); return }                                          // it was only off while it saved
      const next = list.flatMap(r => [...r.addedNodes]).map(n => (n.nodeType !== 1 ? null : n.matches('[data-next]') ? n : n.querySelector('[data-next]'))).find(Boolean)
      go(next || home())
    }
    const shut = () => { if (!away || !lost()) return; const to = away.isConnected ? away : home(); away = null; go(to) }
    const inside = new MutationObserver(moved), around = new MutationObserver(shut)
    inside.observe(root, { childList: true, subtree: true, attributes: true, attributeFilter: ['disabled'] }); around.observe(document.body, { childList: true })
    root.addEventListener('focusin', came); root.addEventListener('focusout', left)
    return () => { inside.disconnect(); around.disconnect(); root.removeEventListener('focusin', came); root.removeEventListener('focusout', left) }
  }, [])
  return <div {...props} ref={box} />
}
// A question that came up after a tap. It takes the keyboard itself, never one of its buttons, and comes into view: under a switch nothing went away.
// Clear of the phone's bottom bar too (p84-asked), so its answers can be tapped where they are.
export function Asked({ label, className = '', ...props }) {
  const box = useRef(null)
  useEffect(() => { box.current.focus({ preventScroll: true }); box.current.scrollIntoView({ block: 'nearest' }) }, [])
  return <div {...props} className={`p84-asked ${className}`} role="group" tabIndex={-1} aria-label={label} ref={box} />
}
