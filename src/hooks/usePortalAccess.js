import { useCallback } from 'react'
import { useLocation } from 'react-router-dom'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { supabase } from '../lib/supabase'
import { invokeBilling, portalState, gateView } from '../lib/billing'
import { useAuth } from './useAuth'
import { useAppSettings } from './useAppSettings'

// Dev only: ?portalstub=none|servicing|leads|unknown|invited feeds the
// rule without a database (none = a fresh self-signup with nothing on; leads = paid
// Leads; P1116: v4 Leads no longer includes servicing), and sticks for the tab so links keep the state
// (?portalstub=off clears it). The whole branch drops out of a production build.
function devStub() {
  if (!import.meta.env.DEV) return null
  const asked = new URLSearchParams(window.location.search).get('portalstub')
  if (asked) sessionStorage.setItem('portalstub', asked)
  const stub = sessionStorage.getItem('portalstub')
  const access = (servicing, leads) => ({ self: true, servicing, leads, unlocked: servicing || leads })
  return {
    none: { access: access(false, false) },
    servicing: { access: access(true, false) },
    leads: { access: access(false, true) },
    unknown: { access: 'unknown' },
    invited: { invited: true, access: null },
  }[stub] || null
}

// Self-signup agents only: agent_portal_access says what they've paid for.
// { access, loading, check, profile }: access is the RPC's jsonb, 'unknown' when
// the RPC or the columns are missing or it errored, null for everyone else (and
// while loading). Never throws, and an invited agent never calls it.
export function usePortalAccess(realProfile) {
  const stub = devStub()
  const profile = stub && realProfile?.role === 'agent'
    ? { ...realProfile, signup_source: stub.invited ? 'invite' : 'self' }
    : realProfile
  const self = profile?.role === 'agent' && profile.signup_source === 'self' && !profile.billing_exempt

  const q = useQuery({
    // The billing columns are in the key: when a page refreshes the profile after
    // a payment (Billing does), the answer is read again.
    queryKey: ['portal-access', profile?.id, profile?.billing_status, profile?.billing_current_period_end, profile?.billing_grace_until, profile?.leads_status],
    enabled: !!self && !stub,
    placeholderData: prev => prev,
    queryFn: async () => {
      const { data, error } = await supabase.rpc('agent_portal_access')
      if (error) throw error
      return data
    },
  })

  // One look: heal from Stripe, then ask again. Resolves to the new access value.
  const check = async () => {
    if (stub) return stub.access
    await invokeBilling('status').catch(() => {})
    const r = await q.refetch()
    return r.isError ? 'unknown' : r.data
  }

  if (!self) return { profile, access: null, loading: false, check }
  if (stub) return { profile, access: stub.access, loading: false, check }
  return { profile, access: q.isError ? 'unknown' : q.data ?? null, loading: q.isPending, check }
}

// The rule, the view for this page and the moves the gate needs. view:
//   open | paused | servicing   gateView
//   loading    a self-signup's answer isn't in yet: nothing rather than a flash
// P1114: no welcome, confirm or "You're in" views any more: a self-signup lands on the real portal with nothing on.
export function usePortal() {
  const { profile: realProfile, refreshProfile } = useAuth()
  const { pathname } = useLocation()
  const qc = useQueryClient()
  const { profile, access, loading, check } = usePortalAccess(realProfile)
  const { data: settings } = useAppSettings()
  const state = portalState(profile, access, settings)

  let view = gateView(state, pathname)
  if (loading) view = 'loading'

  // Paid: pick up the new profile and whatever opened (no reload).
  const refreshAll = useCallback(async () => {
    await refreshProfile()
    await qc.invalidateQueries()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [qc])

  return { ...state, profile, loading, view, check, refreshAll }
}
