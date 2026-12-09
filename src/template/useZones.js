// P1136 — the Dialer's time-zone panel data (DialerZones.jsx renders it).
import { useEffect, useMemo, useState } from 'react'
import { zoneRows, bestTime, nextOpenWords } from '../lib/callZones.js'

// rx.hours() = my_dialer_hours (migration 312): { rules, waiting, next_open, next_state }. Fetched on open, every minute,
// and whenever the number ready to call changes. The clock ticks every 30 s so "Open now" flips on time.
export function useZones(rx, tz, ready) {
  const [hours, setHours] = useState(null)
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    let live = true
    const load = () => (rx.hours ? rx.hours() : Promise.resolve(null)).then(h => { if (live) setHours(h) }).catch(() => {})
    load()
    const t = setInterval(load, 60_000)
    return () => { live = false; clearInterval(t) }
  }, [rx, ready])
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 30_000); return () => clearInterval(t) }, [])
  return useMemo(() => {
    const rows = zoneRows(hours?.rules, now, tz)
    return { rows, best: bestTime(rows, tz), nextOpen: nextOpenWords(hours, rows, now, tz) }
  }, [hours, now, tz])
}
