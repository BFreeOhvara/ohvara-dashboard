// P1116 — the upgrade nudge for uploaders. Once an agent without Fresh leads has booked about 20 appointments from
// their own leads (admin setting billing_settings.upgrade_nudge_after; null = off), Overview and Leads say so and offer
// Start Leads. Dismissible; it comes back at most once a month. Real: the server decides (my_upgrade_nudge, migration
// 295) and remembers the dismiss (dismiss_upgrade_nudge). Sample: ?nudge=1 previews it (20 booked); a dismiss lasts
// for this browser tab.
import { useCallback, useEffect, useState, useSyncExternalStore } from 'react'
import { supabase } from '../lib/supabase'
import { SETTINGS } from '../lib/priceBook'

const store = (initial) => {
  let v = initial
  const subs = new Set()
  return { get: () => v, set: n => { v = n; subs.forEach(f => f()) }, subscribe: f => { subs.add(f); return () => subs.delete(f) } }
}
// The admin preview's setting, in this browser.
export const sampleNudgeAfter = store(SETTINGS.nudgeAfter)
const sampleDismissed = store(false)

const previewOn = () => typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('nudge') === '1'

// The words on the card: "You've booked 20 appointments from your own leads."
export const nudgeLine = n => `You've booked ${n} appointment${n === 1 ? '' : 's'} from your own leads.`
export const NUDGE_ASK = 'Want fresh mortgage protection leads too?'

// Agent: { show, booked, dismiss }. hasLeads = Fresh leads already on (never shows then).
export function useUpgradeNudge({ real = false, hasLeads = false } = {}) {
  const [st, setSt] = useState(null)
  const hidden = useSyncExternalStore(sampleDismissed.subscribe, sampleDismissed.get, sampleDismissed.get)
  useEffect(() => {
    if (!real || hasLeads) return undefined
    let live = true
    supabase.rpc('my_upgrade_nudge').then(({ data, error }) => { if (live && !error && data) setSt(data) })
    return () => { live = false }
  }, [real, hasLeads])
  const dismiss = useCallback(async () => {
    if (!real) { sampleDismissed.set(true); return }
    setSt(s => ({ ...(s || {}), show: false }))
    await supabase.rpc('dismiss_upgrade_nudge')
  }, [real])
  if (hasLeads) return { show: false, booked: 0, dismiss }
  if (!real) return { show: previewOn() && !hidden, booked: SETTINGS.nudgeAfter || 20, dismiss }
  return { show: !!st?.show, booked: st?.booked ?? 0, dismiss }
}

// Admin: the setting (null = off). Real: undefined while loading.
export function useNudgeAfter(real = false) {
  const sample = useSyncExternalStore(sampleNudgeAfter.subscribe, sampleNudgeAfter.get, sampleNudgeAfter.get)
  const [v, setV] = useState(undefined)
  useEffect(() => {
    if (!real) return undefined
    let live = true
    supabase.rpc('admin_upgrade_nudge_get').then(({ data, error }) => { if (live) setV(error ? null : data ?? null) })
    return () => { live = false }
  }, [real])
  return real ? v : sample
}

export const clampNudge = v => (v == null || v === '' ? null : Math.min(500, Math.max(1, Math.round(Number(v)) || 1)))

export async function saveNudgeAfter(v, real) {
  const n = clampNudge(v)
  if (!real) { sampleNudgeAfter.set(n); return n }
  const { error } = await supabase.rpc('admin_upgrade_nudge_set', { p_after: n })
  if (error) throw new Error(/admin_upgrade_nudge_set/.test(error.message || '') ? 'This setting goes live once migration 295 is applied.' : error.message)
  return n
}
