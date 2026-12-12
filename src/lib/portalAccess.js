// Who gets into the agent portal, and what each page shows them. No imports, so
// `node --test` can load it as is. billing.js re-exports what the app uses.
//
// This only decides what to render. The real boundary is in the database
// (migration 190's triggers and policies).
//
//   Not an agent, or comped:  open.
//   Every other agent (P1153: invited and self-signup alike): never locked out.
//     They land on the real portal with nothing on and pay when they turn
//     something on. servicing / leads come from agent_portal_access; without paid
//     servicing they can't submit or add clients (needsServicing). If the answer
//     is unknown (the RPC is missing or errored) it reads as nothing on.
//   The old P673 weekly-subscription lock for invited agents is gone (P1153): it
//   locked every invited agent whose billing_status wasn't active.

const future = (iso, now) => !!iso && new Date(iso).getTime() > now

// The old P673 rule, kept for its grace answer only (portalState never locks).
//   { locked, grace } — grace = past_due but still inside the buffer.
// Only agents are ever billed; everyone else always has access.
export function billingAccess(profile, enforced, now = Date.now()) {
  // Gate applies only to role=agent with billing_exempt=false (P673).
  if (!profile || profile.role !== 'agent' || profile.billing_exempt || !enforced) return { locked: false, grace: false }
  switch (profile.billing_status) {
    case 'active':
    case 'exempt':
      return { locked: false, grace: false }
    case 'past_due':
      return future(profile.billing_grace_until, now)
        ? { locked: false, grace: true }
        : { locked: true, grace: false }
    case 'canceled':
      // Cancelled at period end: the paid week still counts.
      return { locked: !future(profile.billing_current_period_end, now), grace: false }
    default:
      return { locked: true, grace: false }
  }
}

// An agent on the pay-for-what-you-need model: every agent who isn't comped (P1153).
export const billedAgent = profile => !!profile && profile.role === 'agent' && !profile.billing_exempt

// Still on an old weekly subscription (an invited agent from before P1114): their
// picks fall back to the old one-word products. Everyone else's picks are exactly what's on.
export const oldSubscriber = profile =>
  billedAgent(profile) && profile.signup_source !== 'self' &&
  (!!profile.stripe_subscription_id || ['active', 'past_due', 'canceled'].includes(profile.billing_status))

// access: the jsonb from agent_portal_access ({ self, servicing, leads, unlocked }),
// or anything else ('unknown', null) when it couldn't be read.
// `locked` stays in the shape for old readers; it is always false.
export function portalState(profile, access, settings, now = Date.now()) {
  const open = { locked: false, grace: false, servicing: true, leads: false, needsServicing: false, self: false, unknown: false }
  if (!billedAgent(profile)) return open

  const known = !!access && typeof access === 'object'
  const servicing = known && !!access.servicing
  return {
    ...open,
    // A failed renewal of something they bought gets the banner while the grace lasts.
    grace: billingAccess(profile, true, now).grace,
    servicing,
    leads: known && !!access.leads,
    needsServicing: !servicing,
    self: profile.signup_source === 'self',
    unknown: !known,
  }
}

const SERVICING_PAGES = ['/agent/submit', '/agent/book', '/agent/clients']

// What a page shows for a portalState: 'open' | 'servicing'. No 'paused' any more (P1153).
export function gateView(state, pathname) {
  return state.needsServicing && (SERVICING_PAGES.includes(pathname) || pathname.startsWith('/agent/clients/')) ? 'servicing' : 'open'
}
