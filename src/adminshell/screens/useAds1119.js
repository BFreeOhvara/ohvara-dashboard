// P1119 — admin_meta_ads() for Admin › Ads and Admin › Creatives: loads once on the real admin side, `load` refreshes.
import { useKept } from '../../hooks/useKept'
import { ADS as api } from '../../hooks/metaAdsReal'
import { useAdmSource } from '../data'

export function useAdsData() {
  const src = useAdmSource()
  const { data, error, reload: load } = useKept('adm-ads', api.load, src === 'real')
  return { src, d: data || (error ? { error } : null), load }
}
