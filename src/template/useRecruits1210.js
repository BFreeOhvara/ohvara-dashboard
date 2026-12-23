import { useKept } from '../hooks/useKept'
import { apiKey } from '../lib/keep.js'
import { newCount } from '../lib/recruit1210.js'

// P1210 — The data, loaded once by the Team page (so the tab's badge shows before the tab opens) and after every change.
export function useRecruits(api, on) {
  const has = on && typeof api?.recruits === 'function'
  const { data, error, reload } = useKept(apiKey(api, 'recruits'), () => api.recruits(), has)
  return { data, error, reload, badge: newCount(data?.apps) }
}

