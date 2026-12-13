// P1161 — Fresh leads open or Coming soon, sample side (lib/freshLeads1161.js). Real: hooks/freshReal.js.
import { useSyncExternalStore } from 'react'
import { sampleFresh } from '../lib/freshLeads1161.js'

export const SAMPLE_FRESH = {
  useOpen: () => useSyncExternalStore(sampleFresh.subscribe, sampleFresh.get),
  set: async on => { sampleFresh.set(on); return !!on },
}
