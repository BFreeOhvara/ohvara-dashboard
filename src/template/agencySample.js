// P1131 — sample agency data (the my_agency / my_team_pays shapes from migrations 308-309), so the Start a team flow and
// the owner's team billing page work in sample mode before anything is applied. Nothing here touches the network.
import { AGENCY_PRICES, HOUSE_PRICES } from '../lib/agency1131.js'

const iso = n => { const d = new Date(); d.setDate(d.getDate() + n); return d.toISOString().slice(0, 10) }
const at = n => new Date(Date.now() - n * 86400000).toISOString()

const ROSTER = [
  ['s-own', 'You', true, { leads: true, servicing: true, dialer: true }],
  ['s-ana', 'Ana Ruiz', false, { leads: true, servicing: false, dialer: true }],
  ['s-ben', 'Ben Cole', false, { leads: true, servicing: true, dialer: true }],
  ['s-cara', 'Cara Lin', false, { leads: false, servicing: true, dialer: true }],
  ['s-dev', 'Dev Shah', false, { leads: true, servicing: false, dialer: true }],
  ['s-eli', 'Eli Park', false, { leads: false, servicing: false, dialer: true }],
  ['s-fay', 'Fay Moss', false, { leads: true, servicing: true, dialer: true }],
  ['s-gus', 'Gus Hale', false, { leads: false, servicing: false, dialer: true }],
  ['s-hana', 'Hana Ito', false, { leads: true, servicing: false, dialer: true }],
]

// Rebuild the bill lines from the sponsorships, the way agency_bill_lines does on the server.
export function sampleBill(sponsors, roster = ROSTER, prices = AGENCY_PRICES) {
  const agents = roster.filter(r => !r[2])
  const lines = sponsors.map(s => {
    const covered = agents.filter(([id, , , has]) => (!s.agent_id || s.agent_id === id)
      && (s.product === 'leads_monthly' ? has.leads : s.product === 'servicing' ? has.servicing : true))
    const unit = { dialer: prices.dialer_cents, leads_monthly: prices.leads_monthly_cents, servicing: prices.servicing_cents,
      leads_setup: prices.setup_fee_cents }[s.product] ?? null
    const monthly = ['dialer', 'leads_monthly', 'servicing'].includes(s.product)
    return {
      id: s.id, product: s.product, scope: s.agent_id ? 'agent' : 'team', agent_id: s.agent_id || null,
      agent: s.agent_id ? roster.find(r => r[0] === s.agent_id)?.[1] : null, status: s.status, ends_on: s.ends_on || null,
      monthly, weekly: s.product === 'dialer', count: covered.length, unit_cents: unit, monthly_cents: monthly ? covered.length * unit : 0,
      paid_30d_cents: 0,
      agents: covered.map(([id, name]) => ({ agent_id: id, name, cents: monthly ? unit : 0 })),
    }
  })
  // P1157: a team Dialer + Text campaign is weekly, so it isn't on the monthly total.
  return { lines, monthly_cents: lines.reduce((t, l) => t + (l.weekly ? 0 : l.monthly_cents), 0), plan_cents: prices.plan_cents }
}

export function sampleAgency(state = 'active', sponsors = SAMPLE_SPONSORS) {
  if (state === 'none') return { team: null, prices: AGENCY_PRICES, card: 'Visa ending 4242' }
  // P1156: our own team's Team Leader (?agency=house): the same page, no team fee, our team prices.
  if (state === 'house') {
    const d = sampleAgency('active', sponsors)
    return { ...d, team: { ...d.team, id: 's-ours', name: 'Saint Imperial', kind: 'house', status: 'active', npn: null, size: null, period_start: null, period_end: null, plan_cents: 0 },
      prices: HOUSE_PRICES, bill: sampleBill(sponsors, ROSTER, HOUSE_PRICES),
      charges: d.charges.filter(c => c.kind !== 'agency_month').map(c => (c.kind === 'dialer_month' ? { ...c, cents: HOUSE_PRICES.dialer_cents } : c)) }
  }
  const bill = sampleBill(sponsors)
  return {
    team: { id: 's-team', name: 'Summit Life Group', status: state, npn: '19283746', size: '6-15', period_start: iso(-27), period_end: iso(3),
            grace_until: state === 'past_due' ? at(-3) : null, plan_cents: AGENCY_PRICES.plan_cents },
    prices: AGENCY_PRICES,
    bill,
    roster: ROSTER.map(([id, name, owner, has]) => ({ agent_id: id, name, owner, joined_at: at(owner ? 30 : 12), has,
      covered: owner ? [] : sponsors.filter(s => !s.agent_id || s.agent_id === id).map(s => s.product) })),
    charges: [
      { id: 'c1', kind: 'agency_month', cents: 29900, status: state === 'past_due' ? 'failed' : 'paid', note: 'Ohvara Agency plan', at: at(27), agent: null },
      { id: 'c2', kind: 'dialer_month', cents: 12900, status: 'paid', note: 'Dialer + Text campaign · paid by your team', at: at(12), agent: 'Ana Ruiz' },
      { id: 'c3', kind: 'reactivation_delivery', cents: 1200, status: 'paid', note: 'Appointment · paid by your team', at: at(2), agent: 'Cara Lin' },
    ],
    failed: state === 'past_due' ? 1 : 0,
    card: 'Visa ending 4242',
  }
}

export const SAMPLE_SPONSORS = [
  { id: 'sp1', product: 'dialer', agent_id: null, status: 'active' },
  { id: 'sp2', product: 'servicing', agent_id: 's-cara', status: 'active' },
]

export const SAMPLE_TEAM_PAYS = { team: 'Summit Life Group', team_status: 'active', team_ends: null,
  items: [{ product: 'dialer', ends_on: null }] }
