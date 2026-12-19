import { useCallback, useEffect, useState } from 'react'
import { newCount } from '../lib/recruit1210.js'

// P1210 — The data, loaded once by the Team page (so the tab's badge shows before the tab opens) and after every change.
export function useRecruits(api, on) {
  const [s, setS] = useState({ data: null, error: null })
  const has = on && typeof api?.recruits === 'function'
  const load = useCallback(() => (has
    ? api.recruits().then(d => setS({ data: d, error: null }), e => setS(x => ({ data: x.data, error: e.message })))
    : Promise.resolve()), [api, has])
  useEffect(() => { load() }, [load])
  return { ...s, reload: load, badge: newCount(s.data?.apps) }
}

