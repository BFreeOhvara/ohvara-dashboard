// P1210 — the leader's Recruiting tab (applications from saintimperialgroup.com and Ohvara accounts) and the WhatsApp team roster.
// Pure helpers only: the page (template/Recruiting1210.jsx, template/WaTeam1210.jsx) and the unit tests share them.

export const STAGES = [
  ['new', 'New'], ['booked', 'Call booked'], ['contacted', 'Contacted'], ['interview', 'Interview'], ['contracting', 'Contracting'],
  ['joined', 'Joined'], ['not_fit', 'Not a fit'],
]
// P1223: the rest of the path (the Tracker's steps). On this tab they sit under Joined; a card says the exact step.
export const LATER = [['studying', 'Studying'], ['exam', 'Exam booked'], ['passed', 'Passed'], ['npn', 'NPN + fingerprints'], ['academy', 'Academy'], ['signoff', 'Orientation + sign-off'], ['selling', 'Selling']]
const LATER_SET = new Set(LATER.map(([k]) => k))
const groupOf = s => (LATER_SET.has(s) ? 'joined' : s)
// The stage picker on a card, in path order.
export const PICK_STAGES = [...STAGES.slice(0, 4), ...LATER.slice(0, 4), STAGES[4], STAGES[5], ...LATER.slice(4), STAGES[6]]
const STAGE_WORD = Object.fromEntries([...STAGES, ...LATER])
export const stageWord = s => STAGE_WORD[s] || 'New'
// Chip colour per stage: new needs someone (warn), in progress (blue), joined (green), not a fit (mute).
export const stageTone = s => (s === 'new' ? 'warn' : s === 'booked' ? 'violet' : groupOf(s) === 'joined' ? 'green' : s === 'not_fit' ? 'mute' : 'blue')

export const PATHS = [['licensed', 'Licensed'], ['getting_licensed', 'Getting licensed'], ['team', 'Leads a team']]
const PATH_WORD = Object.fromEntries(PATHS)
export const pathWord = (p, licensed) => PATH_WORD[p] || (licensed ? 'Licensed' : 'Getting licensed')

export const YEARS_WORD = { new: 'New to insurance', lt1: 'Under 1 year', '1-2': '1–2 years', '3-5': '3–5 years', '6-10': '6–10 years', '10+': '10+ years' }
export const yearsWord = y => YEARS_WORD[y] || ''

// P1232: applied from Billing in the portal, on their own Ohvara account.
export const ACCOUNT_SOURCE = 'Ohvara account'
// Where they came from: the ad's utm_source (+ campaign), else the page they applied on, else "Website".
export function sourceOf(a) {
  const u = a?.utm || {}
  if (a?.source === ACCOUNT_SOURCE) return ACCOUNT_SOURCE
  if (u.source) return u.campaign ? `${u.source} · ${u.campaign}` : u.source
  const s = String(a?.source || '').split('?')[0]
  return s && s !== '/' ? `Website ${s}` : 'Website'
}
// The filter key for "Source": the utm_source, or "website".
export const sourceKey = a => (a?.source === ACCOUNT_SOURCE ? ACCOUNT_SOURCE : String(a?.utm?.source || 'website').toLowerCase())

// (512) 555-0101 from +15125550101.
export function phoneShown(e) {
  const d = String(e || '').replace(/\D/g, '').replace(/^1(?=\d{10}$)/, '')
  return d.length === 10 ? `(${d.slice(0, 3)}) ${d.slice(3, 6)}-${d.slice(6)}` : String(e || '')
}
// Masked for lists of numbers we only know from WhatsApp: (•••) •••-0101.
export const phoneMasked = ends => (/^\d{4}$/.test(String(ends || '')) ? `(•••) •••-${ends}` : 'Hidden number')

// Filters: stage ('all' | 'open' | a stage), path ('all' | a path), source ('all' | a sourceKey).
export const OPEN = new Set(['new', 'booked', 'contacted', 'interview', 'contracting'])
export function filterApps(apps = [], { stage = 'open', path = 'all', source = 'all', mine = null } = {}) {
  return (apps || []).filter(a =>
    (stage === 'all' || (stage === 'open' ? OPEN.has(a.stage) : groupOf(a.stage) === stage)) &&
    (path === 'all' || a.path === path) &&
    (source === 'all' || sourceKey(a) === source) &&
    (!mine || a.assigned_to === mine))
}
export function stageCounts(apps = []) {
  const c = Object.fromEntries(STAGES.map(([k]) => [k, 0]))
  for (const a of apps || []) if (a && c[groupOf(a.stage)] !== undefined) c[groupOf(a.stage)]++
  c.open = [...OPEN].reduce((n, k) => n + c[k], 0)
  c.all = (apps || []).length
  return c
}
// The tab's badge: applications nobody has picked up yet (stage New).
export const newCount = apps => (apps || []).filter(a => a?.stage === 'new').length
export const sourceOptions = apps => [...new Set((apps || []).map(sourceKey))].sort((a, b) => (a === 'website') - (b === 'website') || a.localeCompare(b))

// The Joined card's invite button: only while the application is still open (not invited yet, not closed).
export const canInvite = a => groupOf(a?.stage) === 'joined' && a?.status === 'pending' && !a?.invited && !a?.offered && !a?.account
// P1232: they already have an account, so there's nothing to email: Let them in (they say yes in Billing). At any stage.
export const canLetIn = a => Boolean(a?.account) && a?.status === 'pending' && !a?.offered && !a?.on_team
// The answers only the portal's form asks.
export function accountFacts(a) {
  const out = []
  if (a?.states?.length > 1) out.push(a.states.length > 6 ? `${a.states.length} states` : a.states.join(', '))
  if (a?.npn) out.push(`NPN ${a.npn}`)
  if (a?.contracted != null) out.push(a.contracted ? `Contracted with ${a.contracted_with || 'another agency'}` : 'Not contracted anywhere')
  return out
}

// One log line in words.
export function logWords(g) {
  if (!g) return ''
  if (g.kind === 'stage') return `${stageWord(g.from)} → ${stageWord(g.to)}`
  if (g.kind === 'invite') return g.note || 'Invite emailed'
  return g.note || ''
}

// ── WhatsApp roster ───────────────────────────────────────────────────────────────────────────────────────────────
// Missing a name first (so leaders can chase them), then by last deal (newest), then name.
export function rosterSplit(rows = []) {
  const all = [...(rows || [])]
  const missing = all.filter(r => !r.named)
  return { all, missing, named: all.filter(r => r.named) }
}
export const rosterTotals = (rows = [], period = 'month') => (rows || []).reduce((t, r) => {
  t.ap += Number(r?.[period]?.ap) || 0
  t.deals += Number(r?.[period]?.deals) || 0
  return t
}, { ap: 0, deals: 0 })
