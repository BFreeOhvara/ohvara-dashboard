// P1130 (+ P1137: 1 or 2 lines at once, abandons per agent) — the Dialer, the admin side: settings (lines at once, tries, ring time, prices, hours, extra per hour) and who
// has the add-on. Sample store + the real calls (migration 307: admin_dialer, admin_dialer_save). The switch
// (recovery_config.dialer_live) is CC-only, on Brayden's yes.
import { useCallback, useEffect, useState, useSyncExternalStore } from 'react'
import { supabase } from '../lib/supabase'
import { DIALER_DEFAULTS } from '../lib/dialer.js'

let sample = {
  live: false,
  settings: { lines_at_once: 2, max_tries: 3, ring_secs: 25, ...DIALER_DEFAULTS, text_block: 1000, cost_cents_per_hour: 180, abandon_max_pct: 3 },
  agents: [
    { agent_id: 'ag-dana', name: 'Dana Whitfield', status: 'active', price_cents: 14900, period_end: '2026-12-15', minutes: 645, included: 1500, texts: 0,
      lines: 2, dropped: false, today: { connects: 38, abandons: 1, pct: 2.6 }, month: { connects: 412, abandons: 6, pct: 1.4 } },
    { agent_id: 'ag-marco', name: 'Marco Reyes', status: 'active', price_cents: 10900, period_end: '2026-12-17', minutes: 1290, included: 1500, texts: 0,
      lines: 1, dropped: true, today: { connects: 21, abandons: 2, pct: 8.7 }, month: { connects: 506, abandons: 11, pct: 2.1 } },
    { agent_id: 'ag-priya', name: 'Priya Nair', status: 'canceling', price_cents: 12900, period_end: '2026-12-14', minutes: 1620, included: 1500, texts: 0,
      lines: 2, dropped: false, today: { connects: 0, abandons: 0, pct: 0 }, month: { connects: 188, abandons: 2, pct: 1.1 } },
  ],
}
const subs = new Set()
const put = n => { sample = n; subs.forEach(f => f()) }
const subscribe = f => { subs.add(f); return () => subs.delete(f) }
const snap = () => sample

export function useAdmDialer(src) {
  const local = useSyncExternalStore(subscribe, snap)
  const [real, setReal] = useState({ loading: true })
  const refresh = useCallback(async () => {
    if (src !== 'real') return
    const { data, error } = await supabase.rpc('admin_dialer')
    setReal(error ? { missing: true } : { ...data, loading: false })
  }, [src])
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { refresh() }, [refresh])
  const save = async next => {
    if (next.lines_at_once != null && ![1, 2].includes(Number(next.lines_at_once))) throw new Error('3 lines at once is coming later.')
    if (src !== 'real') { put({ ...sample, settings: { ...sample.settings, ...next } }); return }
    const { error } = await supabase.rpc('admin_dialer_save', { p: next })
    if (error) throw new Error(error.message || 'Couldn’t save.')
    await refresh()
  }
  return { ...(src === 'real' ? real : local), refresh, save }
}
