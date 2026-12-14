// P1158 — Admin › Numbers, the number bank: pure helpers (starter-set math, answer rate, the carrier-registry CSV) and
// the sample bank the page shows before migration 322 is live or on a sample account.

export const STATES = ['AL', 'AK', 'AZ', 'AR', 'CA', 'CO', 'CT', 'DE', 'FL', 'GA', 'HI', 'ID', 'IL', 'IN', 'IA', 'KS', 'KY', 'LA', 'ME',
  'MD', 'MA', 'MI', 'MN', 'MS', 'MO', 'MT', 'NE', 'NV', 'NH', 'NJ', 'NM', 'NY', 'NC', 'ND', 'OH', 'OK', 'OR', 'PA', 'RI', 'SC', 'SD', 'TN',
  'TX', 'UT', 'VT', 'VA', 'WA', 'WV', 'WI', 'WY']
export const MAX_PER_BUY = 5

export const usd = cents => `$${(Math.round(cents) / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
export const isLive = n => n.status !== 'retired'
export const inBank = n => n.pool === 'bank' && isLive(n)

// The starter set: per_state numbers in every state, counting the bank numbers we already have there.
export function starterPlan(numbers, perState, cents) {
  const have = {}
  for (const n of numbers || []) if (inBank(n) && n.state) have[n.state] = (have[n.state] || 0) + 1
  const rows = STATES.map(state => ({ state, have: have[state] || 0, need: Math.max(0, perState - (have[state] || 0)) }))
  const count = rows.reduce((a, r) => a + r.need, 0)
  return { rows: rows.filter(r => r.need > 0), count, monthly_cents: count * cents, states: rows.filter(r => r.need > 0).length }
}

// One state's starter buy split into requests of at most MAX_PER_BUY.
export function buyBatches(plan) {
  const out = []
  for (const r of plan.rows) for (let left = r.need; left > 0; left -= MAX_PER_BUY) out.push({ state: r.state, count: Math.min(MAX_PER_BUY, left) })
  return out
}

export const answerRate = n => (n.finished7 > 0 ? Math.round((100 * n.answered7) / n.finished7) : null)
export const monthlyCost = (numbers, cents) => (numbers || []).filter(inBank).reduce((a, n) => a + (n.monthly_cents ?? cents), 0)
export const statesCovered = numbers => new Set((numbers || []).filter(n => inBank(n) && n.state).map(n => n.state)).size

export function statusOf(n, now = Date.now()) {
  if (n.status === 'retired') return ['mute', 'Retired']
  if (!n.active) return ['mute', 'Off']
  if (n.status === 'resting' && n.rest_until && new Date(n.rest_until).getTime() > now) {
    return ['warn', `Resting to ${new Date(n.rest_until).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}`]
  }
  return ['green', 'Active']
}

export function assignedWord(n) {
  const a = n.assigned || {}
  if (a.kind === 'agent') return `${a.name || 'An agent'}${a.team ? ' (team line)' : ''}${a.released_at ? ' · leaving' : ''}`
  if (a.kind === 'pool') return 'Pool'
  if (a.kind === 'main') return 'Main line'
  if (a.kind === 'reactivation') return 'Own-leads texts'
  return '—'
}

// Trust Hub layers done, of the ones that can be done (branded waits on Twilio).
export function registrationWord(reg) {
  const keys = ['profile', 'shaken', 'cnam']
  const r = reg || {}
  const done = keys.filter(k => r[k] === 'done').length
  if (!Object.keys(r).length) return ['mute', 'Not registered']
  if (done === keys.length) return ['green', 'SHAKEN/STIR + name']
  if (keys.some(k => String(r[k] || '').startsWith('error'))) return ['warn', 'Registration error']
  return ['blue', `${done} of ${keys.length} done`]
}

// The carrier caller registry: every number we own (not retired) with the business details, one row each.
export const CSV_HEADERS = ['Phone Number', 'Caller ID Name', 'Business Name', 'DBA', 'Website', 'Street', 'City', 'State', 'ZIP', 'EIN',
  'Contact Name', 'Contact Email', 'Contact Phone', 'Industry', 'Call Purpose', 'Number State', 'Max Calls Per Day']
const cell = v => {
  const s = v == null ? '' : String(v)
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
}
export function carrierCsv(numbers, registry = {}, cap = 75) {
  const r = registry || {}
  const rows = (numbers || []).filter(isLive).map(n => [
    n.phone, n.caller_name || 'KINWARD PROTECT', r.business_name, r.display_name, r.website, r.street, r.city, r.state, r.zip, r.ein,
    r.contact_name, r.contact_email, r.contact_phone, r.industry, r.call_purpose, n.state || '', cap,
  ])
  return [CSV_HEADERS, ...rows].map(row => row.map(cell).join(',')).join('\r\n') + '\r\n'
}
export const REGISTRY_FIELDS = [
  ['business_name', 'Legal business name'], ['display_name', 'Name callers see (DBA)'], ['website', 'Website'], ['ein', 'EIN'],
  ['street', 'Street'], ['city', 'City'], ['state', 'State'], ['zip', 'ZIP'], ['contact_name', 'Contact name'],
  ['contact_email', 'Contact email'], ['contact_phone', 'Contact phone'], ['industry', 'Industry'], ['call_purpose', 'Why we call'],
]
export const REGISTRY_STEPS = [
  ['Fill in the business details', 'Legal name, address and EIN must match the Twilio business profile.'],
  ['Download the CSV', 'One row per number we own, with the business details.'],
  ['Register free with the carriers', 'freecallerregistry.com covers AT&T (Hiya), T-Mobile (First Orion) and Verizon (TNS). Create the business, then upload the CSV (copy the columns across if their template names them differently).'],
  ['Tick each number', 'Tick Registered with carriers once the registry confirms it. New numbers need the same steps.'],
]

const day = d => new Date(Date.now() + d * 864e5).toISOString()
export const SAMPLE_BANK = {
  settings: { daily_cap: 75, rest_days: 3, rest_drop_pct: 50, rest_min_calls: 30, callback_days: 30, release_days: 30, monthly_cents: 115,
    per_state: 2, buy_live: false, suggest_live: false, suggest_min_leads: 50, sms_warn_per_day: 250,
    texting: { service: true, area_code_geomatch: true, sticky_sender: true, replies_to_us: true, in_pool: 6, checked_at: day(-0.05) },
    registry: { business_name: 'Ohvara', display_name: 'Kinward Protection', website: 'https://kinwardprotection.com', contact_name: '',
      contact_email: 'support@ohvara.com', contact_phone: '', street: '', city: '', state: '', zip: '', ein: '', industry: 'Insurance',
      call_purpose: 'Calls to people who asked about mortgage protection and life insurance' } },
  numbers: [
    { id: 's1', phone: '+12145550101', area_code: '214', state: 'TX', pool: 'bank', status: 'active', active: true, caller_name: 'KINWARD PROTECT', registration: { profile: 'done', shaken: 'done', cnam: 'done', voice_integrity: 'done', branded: 'waiting' }, carrier_registered: true, monthly_cents: 115, assigned: { kind: 'agent', name: 'Sam Ortiz' }, today: 41, week: 212, answered7: 38, finished7: 190, sticky: 24, texts_today: 38, texts_week: 190, sms_pool: true },
    { id: 's2', phone: '+12145550102', area_code: '214', state: 'TX', pool: 'bank', status: 'active', active: true, caller_name: 'KINWARD PROTECT', registration: { profile: 'done', shaken: 'done', cnam: 'done' }, carrier_registered: true, monthly_cents: 115, assigned: { kind: 'pool' }, today: 63, week: 301, answered7: 57, finished7: 280, sticky: 9, texts_today: 52, texts_week: 240, sms_pool: true },
    { id: 's3', phone: '+15125550103', area_code: '512', state: 'TX', pool: 'bank', status: 'resting', rest_until: day(2), rest_reason: 'Answer rate 6% (usually 19%)', active: true, caller_name: 'KINWARD PROTECT', registration: { profile: 'done', shaken: 'done', cnam: 'done' }, carrier_registered: false, monthly_cents: 115, assigned: { kind: 'pool' }, today: 0, week: 266, answered7: 21, finished7: 250, sticky: 4, texts_today: 0, texts_week: 61, sms_pool: true },
    { id: 's4', phone: '+13055550104', area_code: '305', state: 'FL', pool: 'bank', status: 'active', active: true, caller_name: 'KINWARD PROTECT', registration: { profile: 'done', shaken: 'done', cnam: 'waiting' }, carrier_registered: false, monthly_cents: 115, assigned: { kind: 'agent', name: 'Maria Lopez' }, today: 18, week: 96, answered7: 20, finished7: 88, sticky: 11, texts_today: 12, texts_week: 70, sms_pool: true },
    { id: 's5', phone: '+14075550105', area_code: '407', state: 'FL', pool: 'bank', status: 'active', active: true, caller_name: 'KINWARD PROTECT', registration: { profile: 'done', shaken: 'done', cnam: 'done' }, carrier_registered: false, monthly_cents: 115, assigned: { kind: 'pool' }, today: 75, week: 340, answered7: 70, finished7: 330, sticky: 6, texts_today: 209, texts_week: 820, sms_pool: true },
    { id: 's7', phone: '+19185550107', area_code: '918', state: 'OK', pool: 'bank', status: 'active', active: true, caller_name: 'KINWARD PROTECT', registration: { profile: 'done', shaken: 'done', cnam: 'done' }, carrier_registered: false, monthly_cents: 115, assigned: { kind: 'pool' }, today: 0, week: 0, answered7: 0, finished7: 0, sticky: 0, texts_today: 0, texts_week: 0, sms_pool: true, unused: true, last_used_at: day(-74) },
    { id: 's6', phone: '+14695558416', area_code: '469', state: 'TX', pool: 'main', status: 'active', active: true, caller_name: 'KINWARD PROTECT', registration: {}, carrier_registered: false, assigned: { kind: 'main' }, today: 5, week: 22, answered7: 0, finished7: 0, sticky: 2, texts_today: 0, texts_week: 0, sms_pool: false },
  ],
  suggestions: [
    { id: 'g1', area_code: '602', state: 'AZ', reason: 'home', agent: 'Dana Wells', monthly_cents: 115, created_at: day(-1) },
  ],
  waiting_agents: 1,
  month: { bought: 4, auto: 3, spent_cents: 460, cap_cents: 5000, waiting: 2 },
  list_buys: [
    { plan_id: 'p1', list: 'Texas + Florida aged leads', agent: 'Sam Ortiz', created_at: day(-0.2), leads: 412, covered_pct: 81, count: 5, monthly_cents: 575,
      status: 'cap', bought: 3, spent_cents: 345, start_day: day(0.6).slice(0, 10), list_status: 'working',
      items: [{ key: 'ac:214', kind: 'area', area_code: '214', state: 'TX', leads: 160, status: 'covered' },
        { key: 'ac:713', kind: 'area', area_code: '713', state: 'TX', leads: 90, status: 'bought', phone: '+17135550110' },
        { key: 'ac:305', kind: 'area', area_code: '305', state: 'FL', leads: 51, status: 'bought', phone: '+13055550111' },
        { key: 'ac:407', kind: 'area', area_code: '407', state: 'FL', leads: 33, status: 'bought', phone: '+14075550112' },
        { key: 'ac:512', kind: 'area', area_code: '512', state: 'TX', leads: 0, status: 'cap' },
        { key: 'st:GA', kind: 'state', state: 'GA', leads: 11, status: 'cap' }] },
    { plan_id: 'p2', list: 'Mortgage leads Nov', agent: 'Maria Lopez', created_at: day(-3), leads: 96, covered_pct: 84, count: 0, monthly_cents: 0,
      status: 'none', bought: 0, spent_cents: 0, list_status: 'working',
      items: [{ key: 'ac:305', kind: 'area', area_code: '305', state: 'FL', leads: 80, status: 'covered' }] },
  ],
  log: [
    { at: day(-0.1), action: 'rest', phone: '+15125550103', detail: { rate: 6, usual: 19 } },
    { at: day(-1), action: 'home_assign', phone: '+13055550104', agent: 'Maria Lopez' },
    { at: day(-2), action: 'buy', phone: '+14075550105', cost_cents: 115, by: 'Admin' },
  ],
}

// P1163: texts per number. No cap (a lead keeps one number); near the warning level = add numbers for capacity.
export const textsNear = (n, warn) => !!warn && (n.texts_today || 0) >= Math.ceil(warn * 0.8)
export function textingWord(t) {
  if (!t?.checked_at) return 'Not checked yet'
  if (!t.service) return 'Messaging Service not found'
  return `${t.in_pool ?? 0} in the pool · area code match ${t.area_code_geomatch ? 'on' : 'off'} · sticky sender ${t.sticky_sender ? 'on' : 'off'}`
}

export const LOG_WORD = {
  buy: 'Bought', retire: 'Retired', rest: 'Rested', wake: 'Back on', home_assign: 'Given to an agent', home_release: 'Agent left the plan',
  register: 'Registered', carrier_registered: 'Carrier registry', settings: 'Settings changed', state: 'State set', suggest: 'Suggested buy',
  suggest_dismissed: 'Suggestion dismissed', list_plan: 'List needs numbers', list_hold: 'List waited a morning', cap: 'Cap reached',
  low_balance: 'Twilio balance low',
}

// P1168 — each uploaded list's buy (number_list_plans) and this month against the cap.
export const PLAN_WORD = {
  none: ['mute', 'Nothing to buy'], off: ['mute', 'Buying off'], pending: ['blue', 'Buying'], buying: ['blue', 'Buying'],
  ready: ['green', 'Bought'], cap: ['warn', 'Waiting on the cap'], low_balance: ['rose', 'Top up Twilio'],
}
export const planWord = p => PLAN_WORD[p?.status] || ['mute', p?.status || '—']
export const ITEM_WORD = { buy: 'to buy', covered: 'have it', bought: 'bought', cap: 'cap', wait: 'top up', unavailable: 'none at Twilio', failed: 'failed' }
export const itemLabel = i => (i.kind === 'area' ? `${i.area_code}${i.state ? ` ${i.state}` : ''}` : `${i.state} (state)`)
export const unusedCount = numbers => (numbers || []).filter(n => n.unused).length
