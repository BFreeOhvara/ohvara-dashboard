import { supabase } from '../lib/supabase'
import { ADS } from '../hooks/metaAdsReal'
import { loadBank } from '../hooks/numberBank'
import { loadPool, loadPods } from '../hooks/deedstoneAdmin'
import { useWarmTabs, warmKept } from '../hooks/useWarmTabs'
import { useAdmMeta } from './data'
import { TEAM } from '../hooks/teamReal'
import { AGENCY } from '../hooks/agencyReal'
import { adminCharges } from '../lib/leadSpend'

// P1236: the admin pages that read their own data, loaded quietly once the portal is on screen (hooks/useWarmTabs.js),
// with the same keys the pages use.
export function WarmAdmin() {
  const meta = useAdmMeta()
  useWarmTabs(!!meta && !meta.isLoading && !meta.error, on => warmKept([
    ['adm-teams', TEAM.admin], ['whats-new', TEAM.whatsNew.load], ['adm-agencies', AGENCY.admin], ['adm-pool', loadPool], ['adm-pods', loadPods],
    ['adm-number-bank', loadBank], ['adm-ads', ADS.load], ['adm-charges', () => adminCharges(supabase, 40).then(r => r || [])],
  ], on))
  return null
}
