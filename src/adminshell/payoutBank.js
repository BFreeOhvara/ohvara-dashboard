import { useQuery } from '@tanstack/react-query'
import { supabase } from '../lib/supabase'
import { useConnectOverview } from '../hooks/useFulfillmentPayouts'
import { destination } from '../lib/myPay'
import { isMissing } from '../hooks/agentRealData'
import { useAccount } from '../template/kit'
import { useAdmAdmins } from './data'

// P1004 — the admin payout bank's data (PayoutBank1004.jsx shows it): your own bank from Stripe Connect when signed in
// (a sample bank in the signed-out preview), and owner payouts (off until switched on) from app_settings (migration 275).
// P1099: the owner (profiles.is_owner) gets 100% of the profit. There is no split.
const SAMPLE_BANK = { status: 'ready', text: 'Chase •••• 4821' }

export function useMyPayoutBank() {
  const { live } = useAccount()
  const q = useConnectOverview(!!live)
  if (!live) return { live: false, loading: false, ...SAMPLE_BANK, error: null }
  const status = q.data?.status || 'none'
  const setUp = status === 'ready' || status === 'action_needed'
  return { live: true, loading: q.isLoading, status, text: setUp ? destination(q.data?.account) : null, error: q.error?.message || null, refetch: q.refetch }
}

// app_settings.owner_payouts_on (275). Missing column or signed out: off.
export function useOwnerPayouts() {
  const { live } = useAccount()
  const q = useQuery({
    queryKey: ['p1004', 'owner-payouts'],
    enabled: !!live,
    staleTime: 60e3,
    retry: false,
    queryFn: async () => {
      const { data, error } = await supabase.from('app_settings').select('owner_payouts_on').eq('id', 1).maybeSingle()
      if (error) { if (isMissing(error)) return null; throw error }
      return data
    },
  })
  return { on: q.data?.owner_payouts_on === true }
}

// "All of the profit to Brayden": the owner (profiles.is_owner) is paid 100% of the profit.
export function useOwnerLine() {
  const { data: admins } = useAdmAdmins()
  const owner = admins.find(a => a.owner)
  const first = String(owner?.name || '').trim().split(/\s+/)[0]
  return first ? `All of the profit to ${first}` : 'All of the profit to the owner'
}
