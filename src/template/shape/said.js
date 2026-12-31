import { useSyncExternalStore } from 'react'

// P1293 — what they answered while clicking through the sample ("It's cancelled", "It's done", "It's paid now"), so the page and the lists
// change right away. In memory only: loading the page again starts over, like the rest of the sample.
let state = {}
const subs = new Set()
export const said = () => state
export const say = (id, patch) => { state = { ...state, [id]: { ...state[id], ...patch } }; subs.forEach(f => f()) }
export const unsay = (id, was) => { state = { ...state, [id]: was }; subs.forEach(f => f()) }
export const useSaid = () => useSyncExternalStore(f => { subs.add(f); return () => subs.delete(f) }, said, said)
