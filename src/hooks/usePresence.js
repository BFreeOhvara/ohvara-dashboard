// P1165 — "the portal is open": a ping about once a minute while the page is visible (presence_ping, migration 328),
// so the agent's Team Leader sees them as Available on the Team page. Real accounts only; a failed ping is ignored.
import { useEffect } from 'react'
import { TEAM } from './teamReal'

export const PING_EVERY = 60_000

export function usePresence(on) {
  useEffect(() => {
    if (!on) return undefined
    const ping = () => { if (!document.hidden) TEAM.ping().catch(() => {}) }
    ping()
    const t = setInterval(ping, PING_EVERY)
    document.addEventListener('visibilitychange', ping)
    return () => { clearInterval(t); document.removeEventListener('visibilitychange', ping) }
  }, [on])
}
