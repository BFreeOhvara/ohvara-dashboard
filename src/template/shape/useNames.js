import { useState, useSyncExternalStore } from 'react'
import { useNote } from '../kit'
import { doorOn } from '../doorSample1237.js'
import { SAMPLE_TRACKER, snapshot, subscribe } from '../trackerSample1223.js'

// P1293 — "Eterna has “Vanesa Parks”. Is that one of yours?" Today it's a big card on top of a leader's Agents page. In the new version the bell
// asks it, like every other question about their people, so who's off track stays first on that page.
const NONE = []
export function useNames(leader) {
  const store = useSyncExternalStore(subscribe, snapshot, snapshot), note = useNote(), [busy, setBusy] = useState(false)
  const answer = async (a, o) => {
    setBusy(true)
    const r = await SAMPLE_TRACKER.doorAsk(a.id, o?.id || null)
    note(`${o ? `Got it. ${a.name} is ${o.name}` : r?.new ? `Got it. ${a.name} has their own row now` : a.which ? 'Got it. We left it out' : 'Got it. Not one of yours'}. Sample only`)
    setBusy(false)
  }
  return { asks: leader && doorOn() ? store?.door?.asks || NONE : NONE, busy, answer }
}
