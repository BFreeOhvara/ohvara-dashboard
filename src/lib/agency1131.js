// P1131 — agency owners, as plain logic (no React). The network only goes through the `db` handed in (the supabase
// client), so node --test can fake it. Screens: template/Agency1131.jsx (agent side), adminshell/screens/Agencies1131.jsx.
// Migrations 308 (agencies, agency prices, the $299 plan) and 309 (the owner pays for things for his team) hold the rules.

async function rpc(db, fn, args) {
  const { data, error } = await db.rpc(fn, args)
  if (error) { const e = new Error(error.message || 'Something went wrong. Try again.'); e.code = error.hint || error.code; throw e }
  return data
}

import { payIfAsked, openCard } from './payHere.js'

export const agencyApi = db => ({
  mine: () => rpc(db, 'my_agency'),
  teamPays: () => rpc(db, 'my_team_pays'),
  quote: () => rpc(db, 'agency_quote'),   // P1157: the team fee before they confirm, prorated onto the one monthly bill
  // P1160: no saved card → { status: 'pay' }: the team fee is paid right here in the payment window; the team turns on
  // when Stripe says it's paid. Closing the window throws { code: 'closed' } (nothing charged, team not on).
  start: async ({ name, npn, size, agree }) => {
    const r = await rpc(db, 'agency_start', { p_name: name, p_npn: npn, p_size: size, p_agree: !!agree, p_agree_version: OWNER_AGREEMENT_VERSION })
    const done = await payIfAsked(r, { title: 'Your agency team fee', amount_cents: r?.price_cents })
    return done === r ? r : { ...r, status: done.status === 'processing' ? 'pending' : 'active' }
  },
  cancel: () => rpc(db, 'agency_cancel'),
  keep: () => rpc(db, 'agency_keep'),
  retry: () => rpc(db, 'agency_retry'),
  // P1160: a Team Leader with no saved card pays with his card in the same window first (saved for these charges), then
  // it turns on. Never "go to Billing".
  pay: async (product, agentId, on, words = {}) => {
    const go = () => rpc(db, 'agency_sponsor_set', { p_product: product, p_agent: agentId || null, p_on: on })
    try { return await go() } catch (e) {
      if (e.code !== 'no_card' || !on) throw e
      await openCard({ title: words.title || 'Pay for your agents', then: words.then || null, line: 'Your card is saved for what you pay for your agents. Change it any time in Billing.' })
      return go()
    }
  },
  remove: agentId => rpc(db, 'team_remove_member', { p_agent: agentId }),
  leave: () => rpc(db, 'team_leave'),
  requestJoin: teamId => rpc(db, 'team_request_join', { p_team: teamId }),
  // admin
  admin: () => rpc(db, 'admin_agencies'),
  adminSet: (teamId, action) => rpc(db, 'admin_agency_set', { p_team: teamId, p_action: action }),
  saveSettings: s => rpc(db, 'admin_agency_settings_save', { p: s }),
})

// ── Words and numbers ──────────────────────────────────────────────────────────────────────────────────────────
export const money = (c, cents = false) => (c == null ? '' : `$${(Number(c) / 100).toLocaleString('en-US', { minimumFractionDigits: cents ? 2 : 0, maximumFractionDigits: cents ? 2 : 0 })}`)
// P1157: "Today: $160 for the rest of December. Then $998 every month on the 1st." (agency_quote: the team fee rides on
// the owner's one monthly bill; then_cents is the whole bill).
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']
const nth = n => `${n}${[11, 12, 13].includes(n % 100) ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] || 'th'}`
export function agencyQuoteWords(q) {
  if (!q) return ''
  const [, m, d] = String(q.bill_to || '').slice(0, 10).split('-').map(Number)
  const rest = q.prorated && m ? ` for the rest of ${MONTHS[(m + 10) % 12]}` : ''
  return `Today: ${money(q.today_cents, q.today_cents % 100 !== 0)}${rest}. Then ${money(q.then_cents)} every month on the ${nth(d || new Date().getDate())}.`
}
export const day = d => (d ? new Date(`${String(d).slice(0, 10)}T12:00:00`).toLocaleDateString('en-US', { month: 'short', day: 'numeric' }) : '')

// Mirrors of agency_settings (308 seed; P1138 / migration 314: Servicing $429 + $249 per extra 100). The server's values
// win wherever they're loaded.
export const AGENCY_PRICES = {
  plan_cents: 29900, delivered_cents: 1200, leads_monthly_cents: 59900, setup_fee_cents: 14900,
  servicing_cents: 42900, servicing_base_clients: 100, servicing_step_cents: 24900, dialer_cents: 12900,   // P1157: Dialer + Text campaign $129 a week
}

// P1138 (Brayden, Dec 9): agency Servicing dropped from $449 to $429 (+$249 per extra 100, was $299). Agents already on an
// agency get it from their next bill, no refund or proration. For about one billing month, agents and owners on an
// agency see one line on Billing saying so. Only while the agency price really is the new one (admin can change it).
export const SERVICING_DROP = { from: '2026-12-09', until: '2027-01-10', cents: 42900 }
export function servicingDropNote(prices, today = new Date().toISOString().slice(0, 10)) {
  if (!prices || prices.agency === false) return null
  if (Number(prices.servicing_cents) !== SERVICING_DROP.cents) return null
  if (today < SERVICING_DROP.from || today >= SERVICING_DROP.until) return null
  return `Your servicing price dropped to ${money(SERVICING_DROP.cents)}.`
}
// The public and our-team columns (price book v4, migration 298 team settings, 307 Dialer) for the comparison table.
// P1157: the Dialer + Text campaign is weekly ($149 / $129 agency / $109 our team); no per-appointment price any more.
export const PUBLIC_PRICES = { delivered_cents: 0, leads_monthly_cents: 69900, setup_fee_cents: 29900, servicing_cents: 49900, servicing_step_cents: 29900, dialer_cents: 14900 }
export const HOUSE_PRICES = { delivered_cents: 0, leads_monthly_cents: 49900, setup_fee_cents: 0, servicing_cents: 39900, dialer_cents: 10900 }

export const SIZES = [{ key: '1-5', label: '1 to 5' }, { key: '6-15', label: '6 to 15' }, { key: '16-50', label: '16 to 50' }, { key: '50+', label: 'More than 50' }]

// What an owner can pay for. monthly = billed with each agent's month; the rest as they happen.
export const PRODUCTS = [
  { key: 'dialer', label: 'Dialer + Text campaign', team: 'Team Dialer + Text campaign', monthly: true, weekly: true, price: p => p.dialer_cents, unit: 'a week' },
  { key: 'leads_monthly', label: 'Fresh leads monthly', team: 'Fresh leads monthly', monthly: true, price: p => p.leads_monthly_cents, unit: 'a month', needs: 'leads' },
  { key: 'servicing', label: 'Servicing', team: 'Servicing', monthly: true, price: p => p.servicing_cents, unit: 'a month', needs: 'servicing' },
  { key: 'leads_spend', label: 'Fresh leads daily spend', team: 'Fresh leads daily spend', monthly: false, price: () => null, unit: 'as spent, +10%' },
  { key: 'leads_setup', label: 'Fresh leads setup', team: 'Fresh leads setup', monthly: false, price: p => p.setup_fee_cents, unit: 'once' },
]
export const productOf = k => PRODUCTS.find(p => p.key === k)

// The three-column table on ohvara.com and in the portal: Public / Agency / Our team.
export function priceColumns(agency = AGENCY_PRICES, pub = PUBLIC_PRICES, house = HOUSE_PRICES) {
  const step = c => (c?.servicing_step_cents ? ` (+${money(c.servicing_step_cents)}/100)` : '')
  return [
    { key: 'fresh', label: 'Fresh leads, monthly', pub: money(pub.leads_monthly_cents), agency: money(agency.leads_monthly_cents), house: money(house.leads_monthly_cents) },
    { key: 'setup', label: 'Fresh leads, setup', pub: money(pub.setup_fee_cents), agency: money(agency.setup_fee_cents), house: house.setup_fee_cents ? money(house.setup_fee_cents) : 'Waived' },
    { key: 'spend', label: 'Fresh leads, spend', pub: '+10%', agency: '+10%', house: '+10%' },
    { key: 'serv', label: 'Servicing, 100 clients', pub: `${money(pub.servicing_cents)}${step(pub)}`, agency: `${money(agency.servicing_cents)}${step(agency)}`, house: `${money(house.servicing_cents)} flat` },
    { key: 'dialer', label: 'Dialer + Text campaign, weekly', pub: money(pub.dialer_cents), agency: money(agency.dialer_cents), house: money(house.dialer_cents) },
    { key: 'team', label: 'Agency fee (owner only, gives the team agency prices), monthly', pub: '—', agency: money(agency.plan_cents), house: 'None' },
  ]
}

// "Team dialer: 8 agents × $89 = $712/mo" (monthly) · "Uploaded-lead appointments: Cara · $12 each · $96 last 30 days".
export function lineText(l) {
  const p = productOf(l.product)
  const name = l.scope === 'team' ? p?.team || l.product : `${p?.label || l.product} for ${l.agent || 'one agent'}`
  if (l.monthly) {
    const n = Number(l.count || 0)
    const who = `${n} ${n === 1 ? 'agent' : 'agents'}`
    if (l.product === 'servicing' && l.monthly_cents !== n * (l.unit_cents || 0)) return `${name}: ${who} = ${money(l.monthly_cents)}/mo`
    const per = l.weekly || l.product === 'dialer' ? '/wk' : '/mo'
    return `${name}: ${who} × ${money(l.unit_cents)} = ${money(l.monthly_cents)}${per}`
  }
  const each = l.unit_cents != null ? `${money(l.unit_cents)} ${p?.unit || ''}`.trim() : p?.unit || ''
  return `${name}: ${each} · ${money(l.paid_30d_cents || 0)} last 30 days`
}
export const ROSTER_LINE = 'You’re billed for everyone on your team. Remove agents who leave.'

// P1156 — our own team (Saint Imperial, agent_teams.kind 'house'): its Team Leader gets the agency owner's team page
// with no team fee, at our team prices (HOUSE_PRICES above). Mirrors migration 319's my_agency.
export const isHouse = team => team?.kind === 'house'

export function billTotal(bill) {
  const plan = Number(bill?.plan_cents || 0)
  const items = Number(bill?.monthly_cents || 0)
  return { plan, items, total: plan + items }
}

// Status of the owner's agency, in words, with the tone for its chip.
export const STATUS = {
  pending: ['warn', 'Not paid yet'], active: ['green', 'On'], past_due: ['rose', 'Card declined'], canceling: ['mute', 'Ending'],
  paused: ['mute', 'Paused by Ohvara'], ended: ['mute', 'Off'], removed: ['rose', 'Turned off'],
}
export const isOn = s => s === 'active' || s === 'past_due' || s === 'canceling'

export function statusLine(team) {
  if (!team) return ''
  switch (team.status) {
    case 'pending': return 'Your first $299 hasn’t gone through yet. Check your card and try again.'
    case 'active': return `Renews ${day(team.period_end)}.`
    case 'past_due': return `Your card was declined. Update it by ${day(team.grace_until)} to keep your team on.`
    case 'canceling': return `Ends ${day(team.period_end)}. Your agents were told; they go to public prices at their next bill.`
    case 'paused': return 'Ohvara paused your team. Your team tools are locked. Contact support.'
    case 'removed': return 'Ohvara turned your team off. Contact support.'
    default: return 'Your team is off. Your agents pay public prices. Start it again any time.'
  }
}

// Start a team: what's wrong with the form, field by field ({} = good to go).
export function startErrors({ name, npn, size, agree }) {
  const e = {}
  const n = String(name || '').trim()
  if (n.length < 2 || n.length > 60) e.name = 'Give your team a name (2 to 60 characters).'
  if (!/^\d{1,10}$/.test(String(npn || '').replace(/\D/g, '')) || !String(npn || '').trim()) e.npn = 'Enter your NPN (numbers only).'
  if (!SIZES.some(s => s.key === size)) e.size = 'Pick about how many agents.'
  if (!agree) e.agree = 'Tick the agreement to start your team.'
  return e
}
// The server's refusal (hint) in words for the Start a team form.
export const START_REFUSAL = {
  agree: 'Tick the agreement to start your team.',
  no_card: 'Pay for it right here. Nothing was charged.',
  on_team: 'You’re on a team. Leave it first (Billing, Team), then start your own.',
  leader: 'You already lead a team.',
  on: 'Your team is already on.',
  removed: 'Ohvara turned your team off. Contact support.',
  paused: 'Ohvara paused your team. Contact support.',
}

// Who a product is paid for on the roster: 'team', 'agent' or null. The owner never (his own card pays his own).
export function coverOf(bill, product, agentId) {
  const lines = bill?.lines || []
  if (lines.some(l => l.product === product && l.scope === 'team' && l.status !== 'ended')) return 'team'
  if (lines.some(l => l.product === product && l.scope === 'agent' && l.agent_id === agentId && l.status !== 'ended')) return 'agent'
  return null
}

// What an agent's team pays for them, as "Paid by <team>" words (Billing).
export function paidByWords(pays) {
  const items = (pays?.items || []).map(i => productOf(i.product)?.label || i.product)
  if (!pays?.team || !items.length) return ''
  return `${pays.team} pays for: ${items.join(', ')}.`
}
export const paysFor = (pays, product) => (pays?.items || []).some(i => i.product === product)

// ── P1132: approved legal wording (Brayden, Dec 7; P1131 Agency Legal Drafts §2 and §3) ──────────────────────────
// The owner ticks this in the Start a team drawer before paying; agency_start (310) refuses without it and saves the
// version, these words and the time in agency_owner_agreements.
export const OWNER_AGREEMENT_VERSION = 'p1132-v1'
export const OWNER_AGREEMENT = 'I’m starting an agency on Ohvara. I’ll be charged the Agency plan fee now and every month until I cancel. I’m responsible for every charge I choose to pay for my agents, including for every agent on my team for anything I pay for “for the whole team”, and I’ll remove agents who leave. I confirm the NPN I gave is mine and that my agents are licensed for the states they work in.'
// What an agent reads before joining an agency (Ask to join, and the invite's Create account page).
export function joinNotice(team, owner) {
  const t = String(team || '').trim() || 'this agency'
  const o = String(owner || '').trim() || 'The owner'
  return `You’re joining ${t}. Agency prices replace your current prices from your next bill. ${o} may pay for some products for you; you’ll see “Paid by ${t}” on anything they pay for, and you pay for everything else. If you leave, public prices apply from your next bill.`
}
