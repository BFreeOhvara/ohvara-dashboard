import { apiKey } from '../lib/keep.js'
import { useKept } from '../hooks/useKept'

// The team WhatsApp's people (P1210), house team only. They sit in the same list as the agents (P1230, P1244).
export function useRoster(api, on) {
  const has = on && typeof api?.waRoster === 'function'
  const { data: rows, error: err, reload: load } = useKept(apiKey(api, 'wa-roster'), () => api.waRoster().then(r => r || []), has)
  return { rows, err, load, on: has }
}
