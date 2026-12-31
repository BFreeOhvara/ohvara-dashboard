import { useSyncExternalStore } from 'react'

// P1296 — "Start calling" is one button, on the bar on every page. It asks here and opens Leads; the calling card there (Calling.jsx) takes the
// ask and starts, or says why it can't.
let asked = 0
const subs = new Set(), sub = f => { subs.add(f); return () => subs.delete(f) }, get = () => asked, tell = n => { asked = n; subs.forEach(f => f()) }
export const askToCall = () => tell(asked + 1)
export const callTaken = () => tell(0)
export const useCallAsked = () => useSyncExternalStore(sub, get, get)
