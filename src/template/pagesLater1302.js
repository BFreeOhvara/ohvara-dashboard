import { useSyncExternalStore } from 'react'
import { pagesToSend } from '../lib/team1244.js'

// Who doesn't have their page yet (SendPages1300.jsx), and "Not now" on this device, until somebody else has no page. P1302: the new look counts them too.
const KEY = 'ohvara-pages-later', subs = new Set()
export const later = () => { try { return localStorage.getItem(KEY) || '' } catch { return '' } }
export const notNow = who => { try { localStorage.setItem(KEY, who) } catch { /* private window: it's back next time */ } subs.forEach(f => f()) }
export const good = e => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(String(e || '').trim())
export function sendable(people) { const list = pagesToSend(people), can = list.filter(p => good(p.mail)); return { list, can, who: can.map(p => p.id).sort().join() } }
const sub = f => { subs.add(f); return () => subs.delete(f) }
export function usePagesWait(people, on) { const said = useSyncExternalStore(sub, later, later), { can, who } = sendable(people); return on && can.length > 0 && said !== who ? can.length : 0 }
