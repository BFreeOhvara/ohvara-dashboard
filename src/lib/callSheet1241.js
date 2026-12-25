// P1241 — the call sheet's rules, with no screen and no database: the fields in the order a call goes, what the app still
// needs, and the message for WhatsApp. The server repeats the checks (call_sheet_field, newest in 383_p1249_call_reason.sql):
// change both together (callSheet1241.test.js).
import { leadTypeLabel } from './reactivation.js'
import { privateNumber } from './callSheetGuard1241.js'

export { HEALTH_TO_SHEET, privateNumber, refusedWords, soundsLikeHealth } from './callSheetGuard1241.js'

// ── The sheet ────────────────────────────────────────────────────────────────────────────────────────────────────────────
// g: 'info' or 'health' (kept apart, private). need: the app asks for it. kind: how it's typed. when: only shown then.
// Not answered yet but something about an old policy is there (Athena heard it): shown, never hidden. No hides them.
const replaces = s => { const i = s?.info || {}; return i.replacing === 'yes' || (!i.replacing && !!(i.old_carrier || i.old_number || i.old_plan)) }
export const SECTIONS = [
  { key: 'who', title: 'Who’s calling', fields: [
    { k: 'name', g: 'info', label: 'Full name', need: true, wide: true, auto: 'words' },
    { k: 'phone', g: 'info', label: 'Phone', kind: 'phone', need: true },
    { k: 'state', g: 'info', label: 'State', kind: 'state', need: true },
    { k: 'call_for', g: 'info', label: 'Reason for the call', kind: 'for', wide: true },
    { k: 'why', g: 'health', label: 'Why they called', kind: 'long', wide: true, hint: 'In their words. Only you can open this' },
    { k: 'lead_type', g: 'info', label: 'Lead type', kind: 'type' },
    { k: 'source', g: 'info', label: 'Where the lead came from', kind: 'source' },
  ] },
  { key: 'about', title: 'About them', fields: [
    { k: 'dob', g: 'info', label: 'Birth date', kind: 'date', need: true },
    { k: 'birth_place', g: 'info', label: 'Birth place', need: true, hint: 'State or country' },
    { k: 'height', g: 'health', label: 'Height', need: true, hint: 'Like 5 ft 6' },
    { k: 'weight', g: 'health', label: 'Weight', need: true, mode: 'numeric', hint: 'In pounds' },
    { k: 'tobacco', g: 'health', label: 'Tobacco', kind: 'tobacco', need: true, wide: true },
  ] },
  { key: 'health', title: 'Health', lock: true, fields: [
    { k: 'conditions', g: 'health', label: 'Health conditions', kind: 'long', none: 'None', need: true, wide: true },
    { k: 'medicines', g: 'health', label: 'Medicines', kind: 'long', none: 'None', need: true, wide: true },
    { k: 'doctor', g: 'health', label: 'Doctor', need: true, wide: true, hint: 'Name and city' },
  ] },
  { key: 'money', title: 'Work and money', fields: [
    { k: 'job', g: 'info', label: 'Job', need: true, none: 'Retired' },
    { k: 'income', g: 'info', label: 'Income', need: true, mode: 'decimal', hint: 'A month or a year' },
    { k: 'budget', g: 'info', label: 'Budget a month', mode: 'decimal' },
    { k: 'draft_day', g: 'info', label: 'Draft day', kind: 'day', need: true },
    { k: 'effective', g: 'info', label: 'Effective date', kind: 'date', ahead: true, hint: 'When the new policy starts' },
  ] },
  { key: 'old', title: 'Their old policy', fields: [
    { k: 'replacing', g: 'info', label: 'Replacing an old policy?', kind: 'yesno', need: true, needs: 'Old policy, yes or no', wide: true },
    { k: 'old_carrier', g: 'info', label: 'Old carrier', kind: 'carrier', need: true, when: replaces },
    { k: 'old_number', g: 'info', label: 'Old policy number', need: true, when: replaces },
    { k: 'old_plan', g: 'info', label: 'What happens to it?', kind: 'plan', wide: true, when: replaces },
  ] },
  { key: 'ben', title: 'Beneficiary', fields: [
    { k: 'ben_name', g: 'info', label: 'Their name', need: true, needs: 'Beneficiary name', wide: true, auto: 'words' },
    { k: 'ben_rel', g: 'info', label: 'Relationship', kind: 'rel', need: true },
    { k: 'ben_dob', g: 'info', label: 'Their birth date', kind: 'date', need: true, needs: 'Beneficiary birth date' },
  ] },
  { key: 'reach', title: 'Address and email', fields: [
    { k: 'address', g: 'info', label: 'Street address', need: true, wide: true, auto: 'words' },
    { k: 'city', g: 'info', label: 'City', need: true, auto: 'words' },
    { k: 'zip', g: 'info', label: 'ZIP', need: true, mode: 'numeric' },
    { k: 'email', g: 'info', label: 'Email', mode: 'email', need: true, wide: true },
  ] },
  { key: 'notes', title: 'Notes', lock: true, fields: [
    { k: 'notes', g: 'health', label: 'Anything else', kind: 'long', wide: true },
  ] },
]
export const FIELDS = SECTIONS.flatMap(s => s.fields.map(f => ({ ...f, section: s.key })))
export const fieldOf = k => FIELDS.find(f => f.k === k)
const NEEDED = FIELDS.filter(f => f.need)
export const neededOn = s => NEEDED.filter(f => !f.when || f.when(s))
export const PRIVATE_LINE = 'Social Security, driver’s license and bank numbers: ask for these inside the carrier’s app.'
export const HEALTH_LINE = 'Only you can open this.'

export const TYPES = ['mortgage_protection', 'final_expense', 'iul', 'truckers', 'veterans', 'term_life', 'general_life']
const MORE_TYPES = { policy_help: 'Policy help', policy_review: 'Policy review' }
export const typeLabel = k => (k ? leadTypeLabel(k) || MORE_TYPES[k] || 'Other' : 'No lead type')
export const SOURCES = [['ohvara', 'Ohvara'], ['facebook', 'Facebook'], ['google', 'Google'], ['bought', 'Bought leads'], ['mail', 'Mailer'], ['tv', 'TV or radio'], ['referral', 'Referral'], ['own', 'My own list'], ['other', 'Something else']]
export const sourceLabel = k => (SOURCES.find(s => s[0] === k) || [0, 'No source'])[1]
export const RELS = ['Spouse', 'Son', 'Daughter', 'Parent', 'Brother or sister', 'Partner', 'Friend', 'Estate']
export const TOBACCO = [['no', 'No'], ['yes', 'Yes'], ['quit', 'Quit']]
export const REASONS = [['think', 'Wants to think'], ['spouse', 'Talk it over first'], ['price', 'Price'], ['compare', 'Comparing offers'], ['covered', 'Already covered'], ['busy', 'Bad time'], ['call_dropped', 'Call dropped'], ['no_fit', 'No plan fit'], ['no', 'Not interested'], ['helped', 'Got their answer'], ['other', 'Another reason']]

// P1249: why they called, as a pick list. It's kept apart from "Why they called", their own words, which stays private.
export const CALL_FOR = [['cash_out', 'Cash out'], ['surrender', 'Surrender'], ['new_quote', 'New quote'], ['beneficiary', 'Change beneficiary'], ['death_claim', 'Death claim'], ['payment', 'Payment problem'], ['cancel', 'Cancel'], ['questions', 'Just has questions'], ['other', 'Something else']]
export const callForLabel = k => (CALL_FOR.find(c => c[0] === k) || [0, 'No reason picked'])[1]
export const OLD_PLANS = [['cancel', 'Cancel it'], ['keep', 'Keep it'], ['undecided', 'Not decided']]
// How a quick log ends, and when they're called back unless the agent changes it (days, null = no call back).
// The words are call_sheet_reason() on the server. 'wrong' keeps nothing.
export const ENDS = [['no', 'Not interested', null], ['helped', 'Got their answer', null], ['think', 'Wants to think', 3], ['price', 'Price', null], ['busy', 'Bad time', 1], ['call_dropped', 'Call dropped', 1], ['covered', 'Already covered', null], ['other', 'Another reason', null], ['wrong', 'Wrong number', null]]
export const endLabel = k => ([...ENDS, ...REASONS].find(e => e[0] === k) || [0, ''])[1]
// A policy number can be nine digits, so only what's written like a Social Security number, or called one, is refused.
// The same rule as call_sheet_field() 'old_number'.
export const oldNumberWhy = v => (/(^|[^0-9])[0-9]{3}[-. ]+[0-9]{2}[-. ]+[0-9]{4}([^0-9]|$)/.test(v) ? 'ssn' : /(ssn|social|routing|account|acct|bank|checking|savings|driver|licen)/i.test(v) ? privateNumber(v) : null)
// Somebody already on a sheet: the same phone, and the same first name when both are known (a couple can share a phone).
const first = n => String(n || '').trim().split(/\s+/)[0].toLowerCase()
export function sameCaller(sheets, info, not = null) {
  const d = digits(info?.phone); if (d.length !== 10) return null
  return Object.values(sheets || {}).filter(s => s.id !== not && s.status !== 'wrong' && !s.with_sheet && digits(s.info?.phone) === d && (!first(info.name) || !first(s.info?.name) || first(info.name) === first(s.info.name)))
    .sort((a, b) => (a.status === 'sold') - (b.status === 'sold') || String(b.updated_at).localeCompare(String(a.updated_at)))[0] || null
}

const filled = (s, f) => String(s?.[f.g]?.[f.k] ?? '').trim() !== ''
const good = (s, f) => filled(s, f) && (f.kind !== 'phone' || digits(s.info.phone).length === 10)
export const digits = v => { const d = String(v || '').replace(/\D/g, ''); return d.length === 11 && d[0] === '1' ? d.slice(1) : d }
// What the carrier's app will still ask for, in call order.
export const missing = s => neededOn(s).filter(f => !good(s, f)).map(f => ({ k: f.k, label: f.needs || f.label }))
export const isBlank = s => !FIELDS.some(f => filled(s, f))
export const nameOfSheet = s => String(s?.info?.name || '').trim() || 'New call'
export const firstOf = s => nameOfSheet(s).split(/\s+/)[0]

// ── Dates typed as they're said: 3/4/61, 03041961, 3-4-1961 → 1961-03-04. Null = not a date yet. ───────────────────────────
export function dateFrom(text, now = new Date(), past = true) {
  const t = String(text || '').trim()
  let m = t.match(/^(\d{4})-(\d{2})-(\d{2})$/)
  if (m) m = [0, m[2], m[3], m[1]]
  else m = t.match(/^(\d{1,2})[/\-. ](\d{1,2})[/\-. ](\d{4}|\d{2})$/) || t.match(/^(\d{2})(\d{2})(\d{4})$/)
  if (!m) return null
  let y = Number(m[3])
  if (String(m[3]).length === 2) { y += 2000; if (past && y > now.getFullYear()) y -= 100 }
  const d = new Date(Date.UTC(y, Number(m[1]) - 1, Number(m[2])))
  if (d.getUTCMonth() !== Number(m[1]) - 1 || d.getUTCDate() !== Number(m[2]) || y < 1900 || y > 2099) return null
  if (past && d > now) return null
  return d.toISOString().slice(0, 10)
}
export const dateWords = iso => (/^\d{4}-\d{2}-\d{2}$/.test(iso || '') ? `${iso.slice(5, 7)}/${iso.slice(8)}/${iso.slice(0, 4)}` : '')
export function ageOf(iso, now = new Date()) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso || '')) return null
  const [y, m, d] = iso.split('-').map(Number)
  const a = now.getFullYear() - y - (now.getMonth() + 1 < m || (now.getMonth() + 1 === m && now.getDate() < d) ? 1 : 0)
  return a >= 0 && a < 121 ? a : null
}

// What we already know about a lead, so nobody asks twice. Only blanks are filled.
export function fromLead(l) {
  if (!l) return {}
  const type = l.lead_type || l.product
  return Object.fromEntries(Object.entries({
    name: [l.first_name, l.last_name].filter(Boolean).join(' ').trim() || l.name || '',
    phone: l.rawPhone || l.phone || '', email: l.email || '', city: l.city || '', state: /^[A-Z]{2}$/.test(l.state || '') ? l.state : '',
    lead_type: TYPES.includes(type) || MORE_TYPES[type] ? type : '', source: l.sheetSource || '',
  }).filter(([, v]) => v))
}
export const onlyBlanks = (have, add) => Object.fromEntries(Object.entries(add || {}).filter(([k, v]) => v && !String(have?.[k] ?? '').trim()))

// ── The WhatsApp message ───────────────────────────────────────────────────────────────────────────────────────────────────
// Written the way the deal bot reads (ohvara-bot/src/parse.js): "$1,176 AP / Transamerica / drafts 1/3". No client info.
// The Ref line lets the bot know it's the sale already counted here.
export function shareText(sheet) {
  const s = sheet?.sale
  if (!s?.ap) return ''
  const [, m, d] = String(s.draft || '').split('-').map(Number)
  const ap = Number(s.ap).toLocaleString('en-US', { maximumFractionDigits: 2 })
  return [`$${ap} AP`, [s.carrier, s.product].filter(Boolean).join(' '), m && d ? `drafts ${m}/${d}` : null, `Ref ${sheet.ref}`].filter(Boolean).join('\n')
}
export const shareLink = text => `https://wa.me/?text=${encodeURIComponent(text)}`

// ── What's working ───────────────────────────────────────────────────────────────────────────────────────────────────────────
// rows: [{ lead_type, source, call_for, talked, sales, ap }] → grouped by one of the three, best first. Under 10 calls a
// percent says nothing yet, so there isn't one (rate null).
const LABEL = { source: sourceLabel, call_for: callForLabel, lead_type: typeLabel }
export function working(rows = [], by = 'lead_type') {
  const m = new Map()
  for (const r of rows) {
    const k = r[by] || null; const x = m.get(k) || { key: k, label: LABEL[by](k), talked: 0, sales: 0, ap: 0 }
    x.talked += Number(r.talked) || 0; x.sales += Number(r.sales) || 0; x.ap += Number(r.ap) || 0; m.set(k, x)
  }
  return [...m.values()].map(x => ({ ...x, rate: x.talked >= 10 ? Math.round((x.sales / x.talked) * 100) : null })).sort((a, b) => b.ap - a.ap || b.sales - a.sales || b.talked - a.talked)
}
