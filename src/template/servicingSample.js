// P1011 — Servicing open or Coming soon, sample side (lib/servicing1011.js). Real: hooks/servicingReal.js.
import { useSyncExternalStore } from 'react'
import { sampleServicing } from '../lib/servicing1011.js'

export const SAMPLE_SERVICING = {
  useOpen: () => useSyncExternalStore(sampleServicing.subscribe, sampleServicing.get),
  set: async on => { sampleServicing.set(on); return !!on },
}
