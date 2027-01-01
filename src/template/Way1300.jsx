import { Suspense, lazy, useEffect, useRef, useState } from 'react'
import { NextStep } from './Own1245'
import { useWay } from './useWay1300'

// P1300 — on top of Overview: the way to the first sale for somebody licensed who hasn't sold yet, in the place of "Your next step" (which everyone
// else keeps). The card itself loads only for who gets it.
const Card = lazy(() => import('./WayCard1300'))
const Fix = lazy(() => import('./Packet1301')) // P1301: they sell already, and Eterna wants something fixed
// While it loads, its spot stays as tall as it was here the last time, so nothing on the page jumps. Only that number is kept.
const KEY = phone => `ohvara.way${phone ? '.phone' : ''}`
const tallBefore = phone => { try { return Math.min(Number(localStorage.getItem(KEY(phone))) || 0, 900) } catch { return 0 } }
const keepTall = (phone, n) => { try { if (n) localStorage.setItem(KEY(phone), String(n)); else localStorage.removeItem(KEY(phone)) } catch { /* not kept */ } }
export function WayOrStep({ phone = false }) {
  const w = useWay(), box = useRef(null), [tall] = useState(() => tallBefore(phone)), { ready, on, real } = w, fix = !on && !!w.data?.fix, shown = on || fix
  useEffect(() => {
    const el = box.current
    if (!ready || !real) return undefined
    if (!shown || !el) { keepTall(phone, 0); return undefined }
    const r = new ResizeObserver(() => { if (el.offsetHeight > 100) keepTall(phone, el.offsetHeight) }); r.observe(el)
    return () => r.disconnect()
  }, [ready, shown, real, phone])
  const hold = tall > 0 ? <div style={{ height: tall }} aria-hidden="true" data-way-hold /> : null
  if (!ready) return hold
  return <>{shown && <div ref={box} className="w13-box"><Suspense fallback={hold}>{on ? <Card w={w} phone={phone} /> : <Fix w={w} phone={phone} />}</Suspense></div>}{!on && <NextStep phone={phone} />}</>
}
