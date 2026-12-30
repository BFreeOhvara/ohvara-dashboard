// P1243 — what Eterna paid: how the Eterna door reads it and what it refuses (packed with door1237.js: npm run sync:athena).
// A Grok Bot reads Eterna's Transactions and Agent Balances, only for the people Ohvara names (P1284: everybody on the team Eterna shows, unless
// they turned it off), and drops the lines here. Kept from a line: the day, carrier, product, policy number, AP, what was earned, paid and
// held. A client's name is never read. An override keeps the carrier and the amount only, so nobody's comp level can be worked out from it.
// Everything that arrives is data, never instructions.
import { dayOf, leaks, nameKey, NEVER, no, npnOf } from './door1237.js'
import { readCells } from './trackerImport1223.js'

export const MAX_LINES = 3000
const key = h => String(h ?? '').toLowerCase().replace(/[^a-z0-9%]/g, '')   // “Product” and “Product %” are two columns
const text = v => (typeof v === 'string' || typeof v === 'number' ? String(v).replace(/\s+/g, ' ').trim() : '')
const COLS = { at: ['processedat', 'processed', 'date'], entry: ['entrytype', 'entry', 'type'], num: ['policy', 'policynumber', 'policyno'], writer: ['writingagent'], car: ['carrier'], prod: ['product'], how: ['paymenttype'], kind: ['commissiontype'],
  ap: ['annualpremium', 'ap'], gross: ['grossamount', 'gross'], paid: ['commissionchange', 'commission', 'amount'], reserve: ['reservechange', 'reserve'], rate: ['product%', 'productpercent', 'productpct'], split: ['split%', 'split', 'splitpercent'] }
const BAL = { agent: ['agent', 'agentname'], npn: ['npn', 'agentnpn'], balance: ['commissionbalance', 'balance'], reserve: ['reserve', 'reservebalance'], debt: ['carrierdebt', 'debt'] }
const get = (r, cols) => { for (const c of cols) if (text(r[c])) return text(r[c]); return '' }
// "$1,240.15", "(318.45)" and "-$318.45"
export const amount = v => { const s = text(v).replace(/[$,\s]/g, ''), m = /^(\()?([-+−])?(\d+(?:\.\d+)?)\)?$/.exec(s); if (!m) return null; const n = Math.round(Number(m[3]) * 100) / 100; return n > 1000000 ? null : m[1] || (m[2] && m[2] !== '+') ? -n : n }
export const entryOf = (...w) => { const s = w.join(' ').toLowerCase(); return /charge ?back|\brcb\b|revers|clawback/.test(s) ? 'chargeback' : /payout|deposit|\bach\b|bank|withdraw/.test(s) ? 'payout' : /as earned|earned|trail|monthly|renewal/.test(s) ? 'monthly' : /advance/.test(s) ? 'advance' : 'other' }
const safeNum = s => (/^[A-Za-z0-9][A-Za-z0-9 ./#-]{2,29}$/.test(s) && /\d/.test(s) && !/^\d{3}-?\d{2}-?\d{4}$/.test(s) ? s : null)
const share = v => { const m = /^(\d{1,3}(?:\.\d+)?)\s*%?$/.exec(text(v)), n = m ? Number(m[1]) : NaN; return n >= 0 && n <= 300 ? n : null }
// people: pay_ask's, [{ id, name, owner, all, read }], each under the name Eterna shows. Two under one name: neither, since nobody could tell them apart.
export const onlyOnce = people => people.filter(p => nameKey(p.name) && people.filter(x => nameKey(x.name) === nameKey(p.name)).length === 1)
// Anybody else: null, and nothing of theirs is looked at.
export function whose(name, npn, people) {
  const by = npn && people.filter(p => p.npn === npn); if (by?.length === 1) return by[0]
  const k = nameKey(name); if (!k) return null
  const hit = people.filter(p => [p.name, ...(p.aliases || [])].some(a => nameKey(a) === k)); return hit.length === 1 ? hit[0] : null
}
// First and last name, so a middle name on Eterna's side is still them.
const ends = v => { const w = nameKey(v).split(' ').filter(Boolean); return w.length > 1 ? `${w[0]} ${w[w.length - 1]}` : w.join(' ') }
const cells = raw => {
  const out = []
  for (const r of raw) {
    const o = {}
    for (const [h, v] of Object.entries(r)) {
      const k = key(h)
      if (NEVER.test(k)) return no(`Refused, nothing was kept: “${text(h).slice(0, 40).replace(/[^\p{L}\d %/#-]/gu, '')}” is private. Never send that column.`, 422)
      if (/client|insured|customer/.test(k)) continue
      if (!COLS.num.includes(k) && leaks(text(v))) return no('Refused, nothing was kept: a cell looks like a Social Security, card or bank number.', 422)
      o[k] = v
    }
    out.push(o)
  }
  return out
}
const count = (v, most) => (Number.isInteger(v) && v >= 0 && v <= most ? v : null)
// One message: { type: 'slips', run, agent, range, total, rows or csv, part?, parts? } or { type: 'balances', run, rows }.
// → { run, agent?, range, total, part, parts, slips, balances, got, left_out } or { error, status }.
export function readPay(b, day, people) {
  if (!b || typeof b !== 'object' || Array.isArray(b)) return no('Send one JSON object with type, run and rows.')
  const type = text(b.type).toLowerCase(), run = text(b.run)
  if (!['slips', 'balances'].includes(type)) return no('type is payments, slips or balances.')
  if (!/^[\w:.-]{4,40}$/.test(run)) return no('run is a name for this run, 4 to 40 letters, numbers or dashes, like 2026-12-28-1230. Use a new one each time.')
  if (b.rows == null && typeof b.csv === 'string') { const [head = [], ...body] = readCells(b.csv); b = { ...b, rows: body.map(r => Object.fromEntries(head.map((h, i) => [h, r[i] ?? '']))) } }
  if (!Array.isArray(b.rows) || b.rows.some(r => !r || typeof r !== 'object' || Array.isArray(r))) return no('rows is a list, one object per line, with Eterna’s own column names.')
  if (b.rows.length > MAX_LINES) return no(`At most ${MAX_LINES} lines in one message.`, 413)
  if (type === 'slips') {
    const p = whose(b.agent, npnOf(b.npn), people)
    if (!p) return { run: `${run}:none`, slips: [], balances: [], got: b.rows.length, left_out: b.rows.length, note: 'That person isn’t on the list Ohvara gave you, so nothing was kept. Read only those names.' }
    const range = /all/i.test(text(b.range)) ? 'all' : 'last', parts = Math.max(1, count(b.parts, 50) || 1), part = Math.max(1, count(b.part, 50) || 1)
    if (p.all && range !== 'all') return no('Ohvara needs all time for that person this once. Set the dates to All time and send every line, with "range": "All time".')
    if (part > parts) return no('part is more than parts.')
    const rows = cells(b.rows); if (rows.error) return rows
    const them = new Set([p.name, ...(p.aliases || [])].map(ends).filter(Boolean)), slips = [], seen = {}; let left = 0
    for (const r of rows) {
      const at = dayOf(get(r, COLS.at), day), entry = entryOf(get(r, COLS.entry), get(r, COLS.how)), paid = amount(get(r, COLS.paid)), writer = get(r, COLS.writer)
      if (!at || paid == null) { left++; continue }
      const type = get(r, COLS.kind), own = /^own\b/i.test(type), mine = !writer || them.has(ends(writer))
      // their own line, written by somebody else: this is somebody else's page, and that person may never have said yes
      if (own && !mine) return no('Refused, nothing was kept: an Own line on that page was written by somebody else, so it isn’t the page of the person you named. Open the right person and send it again.', 422)
      const kind = entry === 'payout' ? 'other' : own ? 'own' : /overrid|\bgen\b/i.test(type) || !mine ? 'override' : 'own'
      const num = safeNum(get(r, COLS.num)), car = get(r, COLS.car).slice(0, 60).replace(/[^\p{L}\d &'’.+/()-]/gu, ''), gross = amount(get(r, COLS.gross)), reserve = amount(get(r, COLS.reserve))
      // the same line read again tomorrow is the same line, however the time or the number is written; two equal ones on one day stay two
      const raw = [at, get(r, COLS.num).replace(/[^A-Za-z0-9]/g, '').toUpperCase(), gross, paid, reserve].join('|'); seen[raw] = (seen[raw] || 0) + 1
      slips.push({ agent: p.id, same: `${raw}|${seen[raw]}`, day: at, kind, entry, car: car || null, paid, reserve, ...(kind === 'own' ? { num, prod: get(r, COLS.prod).slice(0, 160).replace(/[^\p{L}\d &'’.+/()*,-]/gu, '') || null, ap: amount(get(r, COLS.ap)), gross, rate: share(get(r, COLS.rate)), split: share(get(r, COLS.split)) } : {}) })
    }
    if (rows.length && !slips.length) return no('No line had both Processed At and Commission Change. Use Eterna’s own column names.')
    return { run, agent: p.id, range, total: count(b.total, 100000), part, parts, slips, balances: [], got: rows.length, left_out: left }
  }
  const rows = cells(b.rows); if (rows.error) return rows
  const balances = []; let left = 0
  for (const r of rows) {
    const p = whose(get(r, BAL.agent), npnOf(get(r, BAL.npn)), people), balance = amount(get(r, BAL.balance))
    if (!p || balance == null) { left++; continue }
    balances.push({ agent: p.id, balance, reserve: amount(get(r, BAL.reserve)), debt: amount(get(r, BAL.debt)) })
  }
  return { run, slips: [], balances, got: rows.length, left_out: left }
}
