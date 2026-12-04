// P1119 — admin_meta_ads() for Admin › Ads and Admin › Creatives: loads once on the real admin side, `load` refreshes.
import { useCallback, useEffect, useState } from 'react'
import { ADS as api } from '../../hooks/metaAdsReal'
import { useAdmSource } from '../data'

export function useAdsData() {
  const src = useAdmSource()
  const [d, setD] = useState(null)
  const load = useCallback(() => api.load().then(setD, e => setD({ error: e.message })), [])
  useEffect(() => {
    if (src !== 'real') return undefined
    let alive = true
    api.load().then(r => { if (alive) setD(r) }, e => { if (alive) setD({ error: e.message }) })
    return () => { alive = false }
  }, [src])
  return { src, d, load }
}
