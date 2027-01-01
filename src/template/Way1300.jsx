import { Suspense, lazy } from 'react'
import { NextStep } from './Own1245'
import { useWay } from './useWay1300'

// P1300 — on top of Overview: the way to the first sale for somebody licensed who hasn't sold yet, in the place of "Your next step" (which everyone
// else keeps). The card itself loads only for who gets it.
const Card = lazy(() => import('./WayCard1300'))
export function WayOrStep({ phone = false }) {
  const w = useWay()
  if (!w.ready) return null
  return w.on ? <Suspense fallback={null}><Card w={w} phone={phone} /></Suspense> : <NextStep phone={phone} />
}
