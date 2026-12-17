// P1188 — read a WhatsApp post and pull out the deal(s): carrier, product, AP. Nothing else leaves this file: no client
// names, no notes, no post text. A post with no AP-looking amount, or a recap/total, is not a deal.
//
// Amounts we read:  "$1,440 AP", "1.2k AP", "1200 AP", "AP: $1,200", "$1,440", "$120/mo" (×12), "$85 a month" (×12),
// "annual premium 1200", "$1.2k". A bare number with no "$", "k" or AP/monthly word ("age 65", "2 deals") is ignored.
// BARE ("$1,440" with no AP or monthly word): opts.bare = 'ap' (default: it's the AP), 'monthly' (×12) or 'skip'.
// A post that says "/mo", "monthly" or "a month" anywhere (and no AP word) makes its bare amounts monthly (×12).

export const CARRIERS = [
  ['Mutual of Omaha', /\b(mutual\s*of\s*omaha|m\.?o\.?o\b|moo\b|omaha)\b/i],
  ['Americo', /\bamerico\b/i],
  ['American Amicable', /\b(american\s*amicable|amam|am\s*am)\b/i],
  ['Aetna', /\b(cvs\s*\/?\s*aetna|aetna|accendo)\b/i],
  ['Transamerica', /\b(transamerica|trans\s*america|trans|ta)\b/i],
  ['Corebridge', /\b(corebridge|aig)\b/i],
  ['Foresters', /\bforesters?\b/i],
  ['Royal Neighbors', /\b(royal\s*neighbors?|rna)\b/i],
  ['Gerber', /\bgerber\b/i],
  ['Prosperity', /\bprosperity\b/i],
  ['Liberty Bankers', /\b(liberty\s*bankers|lbl)\b/i],
  ['Ethos', /\bethos\b/i],
  ['F&G', /\b(f\s*&\s*g|fidelity\s*(&|and)\s*guaranty)\b/i],
  ['National Life', /\b(national\s*life|nlg)\b/i],
  ['John Hancock', /\b(john\s*hancock|hancock)\b/i],
  ['Banner', /\bbanner\b/i],
  ['Lincoln', /\blincoln\b/i],
  ['SBLI', /\bsbli\b/i],
  ['Baltimore Life', /\bbaltimore\s*life\b/i],
  ['Assurity', /\bassurity\b/i],
  ['CICA', /\bcica\b/i],
  ['Polish Falcons', /\bpolish\s*falcons?\b/i],
  ['Instabrain', /\binstabrain\b/i],
  ['GTL', /\b(gtl|guarantee\s*trust)\b/i],
  ['Sentinel', /\bsentinel\b/i],
  ['Fidelity Life', /\bfidelity\s*life\b/i],
  ['Protective', /\bprotective\b/i],
  ['Securian', /\bsecurian\b/i],
  ['Kansas City Life', /\b(kansas\s*city\s*life|kcl)\b/i],
  ['Senior Life', /\bsenior\s*life\b/i],
  ['UHL', /\b(uhl|united\s*home\s*life)\b/i],
  ['Columbian', /\bcolumbian\b/i],
  ['Great Western', /\bgreat\s*western\b/i],
]

export const PRODUCTS = [
  ['Final expense', /\b(final\s*expense|fex|f\.?e\.?|burial)\b/i],
  ['Mortgage protection', /\b(mortgage\s*protection|mortgage|m\.?p\.?)\b/i],
  ['IUL', /\b(iul|indexed\s*universal)\b/i],
  ['GUL', /\b(gul|guaranteed\s*universal)\b/i],
  ['Term life', /\b(term(\s*life)?|rop)\b/i],
  ['Whole life', /\b(whole\s*life|wl)\b/i],
  ['Annuity', /\bannuit(y|ies)\b/i],
  ['Accidental', /\b(accidental|ad&d|add)\b/i],
]

const DEAL_WORD = /\b(sold|closed|close|deal|deals|app|apps|submitted|issued|approved|wrote|written|booked|banked|another\s*one|got\s*one)\b|💰|💸|🔥|🚨|🎉|✅|🏆|💯/iu
const RECAP = /\b(mtd|ytd|wtd|this\s*week|last\s*week|this\s*month|weekly|monthly\s*total|so\s*far|recap|leaderboard|goal)\b/i

// One amount: "$1,440.50", "1.2k", "1200", optional $ and k, then (optionally) a qualifier right after it.
const AMOUNT = /(\$\s*)?(\d{1,3}(?:,\d{3})+(?:\.\d{1,2})?|\d+(?:\.\d+)?)\s*(k\b)?(\s*(?:annual\s*premium|annualized|annual|a\.?p\.?\b|\/\s*(?:mo|month)\b|(?:per|a|\/)\s*month\b|monthly\b|mo\b|mp\b|month\b|\/\s*yr\b|(?:per|a)\s*year\b|yearly\b))?/giu
const BEFORE_AP = /\b(a\.?p\.?|annual\s*premium)\s*[:=-]?\s*$/i
const BEFORE_MONTHLY = /\b(monthly(\s*premium)?)\s*[:=-]?\s*$/i
// Brayden (Dec 16): a dollar amount is the AP unless the post says "mo", "/mo", "monthly" or "a month" (then ×12).
// "mo" counts right after the amount only ("$120 mo"); on its own it could be Missouri or MOO.
const SAYS_MONTHLY = /\/\s*mo\b|\bmonthly\b|\b(a|per)\s+month\b/i

function stripEmoji(s) {
  return String(s || '').replace(/[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}]/gu, ' ').replace(/\u{FE0F}|\u{200D}/gu, '')
}

function find(list, text) {
  for (const [name, re] of list) if (re.test(text)) return name
  return null
}

// All AP-looking amounts in the text with where they sit. Each: { ap, index, end }.
export function amounts(text, opts = {}) {
  const bare = opts.bare || 'ap'
  const monthlyPost = SAYS_MONTHLY.test(text) && !/\ba\.?p\.?\b|annual/i.test(text)
  const out = []
  for (const m of text.matchAll(AMOUNT)) {
    const [whole, dollar, num, k, qual] = m
    const before = text.slice(Math.max(0, m.index - 24), m.index)
    let v = Number(num.replace(/,/g, ''))
    if (!Number.isFinite(v) || v <= 0) continue
    if (k) v *= 1000
    const q = (qual || '').toLowerCase().replace(/\s+/g, '')
    let kind = null
    if (/^(annualpremium|annualized|annual|a\.?p\.?|\/yr|peryear|ayear|yearly)$/.test(q)) kind = 'ap'
    else if (q) kind = 'monthly'
    else if (BEFORE_AP.test(before)) kind = 'ap'
    else if (BEFORE_MONTHLY.test(before)) kind = 'monthly'
    else if ((dollar || k) && monthlyPost) kind = 'monthly'
    else if (dollar || k) kind = bare === 'skip' ? null : bare
    if (!kind) continue
    // "mp" right after an amount = monthly premium; a bare "$" next to a time ("$5 at 3pm") or a phone digit run is not
    if (/^\d{7,}$/.test(num.replace(/,/g, ''))) continue
    if (/\d[:/.-]$/.test(before)) continue
    const ap = Math.round((kind === 'monthly' ? v * 12 : v) * 100) / 100
    if (ap < 50 || ap >= 1000000) continue
    out.push({ ap, index: m.index, end: m.index + whole.length, kind })
  }
  return out
}

// The deals in a post: [{ carrier, product, ap }] (0 to 10). opts.bare: see the top of the file.
export function parseDeals(raw, opts = {}) {
  const text = stripEmoji(raw).replace(/[ \t]+/g, ' ').trim()
  if (!text) return []
  const hasDealSignal = DEAL_WORD.test(raw)
  if (RECAP.test(text) && !/\b(sold|closed)\b/i.test(text)) return []
  const found = amounts(text, opts)
  if (found.length === 0) return []
  const anyCarrier = find(CARRIERS, text)
  const anyProduct = find(PRODUCTS, text.replace(AMOUNT, m => m.replace(/\bmp\b/gi, '')))
  // a plain dollar amount alone (no AP/monthly word, no carrier, no deal word) is chatter: "who owes me $20"
  const strong = found.some(f => f.kind === 'ap' && /a\.?p|annual/i.test(text)) || found.some(f => f.kind === 'monthly')
  if (!strong && !anyCarrier && !hasDealSignal) return []

  if (found.length === 1 || (found.length === 2 && Math.abs(found[0].ap - found[1].ap) < 1)) {
    // one deal ("$1,440 AP ($120/mo)" is one deal said two ways)
    return [{ carrier: anyCarrier, product: anyProduct, ap: found[0].ap }]
  }

  // More than one deal: cut the post at line breaks and "and" / "+" / "&" / ";" / ", ", then read each piece that holds
  // an amount on its own. A piece with two amounts and no break between them is read forward from each amount.
  const pieces = []
  const SEP = /\n|\s+(?:and|plus)\s+|\s[+&]\s|;|,\s/gi
  let last = 0
  for (const m of text.matchAll(SEP)) { pieces.push([last, m.index]); last = m.index + m[0].length }
  pieces.push([last, text.length])
  const deals = []
  for (const [a, b] of pieces) {
    const inside = found.filter(f => f.index >= a && f.index < b)
    inside.forEach((f, i) => {
      const fwd = text.slice(f.index, i + 1 < inside.length ? inside[i + 1].index : b)
      const back = text.slice(i === 0 ? a : inside[i - 1].end, f.index)
      const seg = inside.length === 1 ? text.slice(a, b) : fwd
      const noQ = s => s.replace(AMOUNT, m => m.replace(/\bmp\b/gi, ''))
      deals.push({
        carrier: find(CARRIERS, seg) || (inside.length > 1 ? find(CARRIERS, back) : null),
        product: find(PRODUCTS, noQ(seg)) || (inside.length > 1 ? find(PRODUCTS, noQ(back)) : null),
        ap: f.ap,
      })
    })
  }
  return deals.slice(0, 10)
}

// ── Brayden's deal rules (Dec 17) ────────────────────────────────────────────────────────────────────────────────────
// Track only AP, carrier and draft date (not product). Only APPROVED deals count: a post that says underwriting / UW /
// pending / "if approved" / submitted is ignored completely (the agent posts it again once approved). Draft date = a
// date in the post ("1/3" = Jan 3) or IMM (drafts immediately = the day it was posted). A deal with no date and no IMM
// goes to the leaders to confirm. A monthly list with a "Total" line = monthly premiums: AP = total × 12.
export const NOT_APPROVED = /\b(underwriting|u\/?w|pending|if\s+approved|submitted|submit)\b/i
const IMM = /\b(imm|immediate(ly)?|drafts?\s+today)\b/i
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec']

// The post's day in Central time as 'YYYY-MM-DD'.
export function dayOf(at) {
  const d = new Date(at)
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Chicago', year: 'numeric', month: '2-digit', day: '2-digit' }).format(d)
}
const ymd = (y, m, d) => `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`
function realDate(y, m, d) { const t = new Date(Date.UTC(y, m - 1, d)); return t.getUTCMonth() === m - 1 && t.getUTCDate() === d }

// A month/day with no year is the one closest ahead of the post (posted Dec 17, "1/3" = Jan 3 next year); a date up to
// 45 days before the post keeps the post's year (a late post about a draft that already ran).
function withYear(m, d, y, postedDay) {
  if (y) { y = Number(y); if (y < 100) y += 2000; return realDate(y, m, d) ? ymd(y, m, d) : null }
  const [py] = postedDay.split('-').map(Number)
  for (const yy of [py, py + 1]) {
    if (!realDate(yy, m, d)) continue
    const days = (Date.UTC(yy, m - 1, d) - Date.parse(postedDay + 'T00:00:00Z')) / 864e5
    if (days >= -45) return ymd(yy, m, d)
  }
  return null
}

// The draft date written in text ("IMM", "1/3", "1/3/27", "Jan 3", "January 3rd") as 'YYYY-MM-DD', or null.
export function draftOf(text, postedAt) {
  const t = String(text || '')
  const posted = dayOf(postedAt)
  if (IMM.test(t)) return posted
  const md = t.match(/(?<![\d$.,])(\d{1,2})\s*\/\s*(\d{1,2})(?:\s*\/\s*(\d{2}|\d{4}))?(?![\d.,%])/)
  if (md) { const m = Number(md[1]); const d = Number(md[2]); if (m >= 1 && m <= 12 && d >= 1 && d <= 31) return withYear(m, d, md[3], posted) }
  const named = t.match(/\b(jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*\.?\s+(\d{1,2})(?:st|nd|rd|th)?\b/i)
  if (named) return withYear(MONTHS.indexOf(named[1].slice(0, 3).toLowerCase()) + 1, Number(named[2]), null, posted)
  return null
}

// "Total $83.30" in a list of monthly premiums → the AP (× 12, unless the line itself says AP / annual).
function totalAp(text) {
  const line = text.split(/\n/).find(l => /\btotal\b/i.test(l) && /\d/.test(l))
  if (!line || RECAP.test(text)) return null
  const m = line.match(/\$?\s*(\d{1,3}(?:,\d{3})+(?:\.\d{1,2})?|\d+(?:\.\d{1,2})?)/)
  if (!m) return null
  const v = Number(m[1].replace(/,/g, ''))
  const ap = /a\.?p\.?\b|annual/i.test(line) ? v : v * 12
  return ap >= 50 && ap < 1000000 ? Math.round(ap * 100) / 100 : null
}

// The simple rules (the backup when the AI isn't set up or fails).
// → { status: 'approved' | 'not_approved' | 'none', deals: [{ ap, carrier, draft }] } (draft null = needs a leader)
export function readPostRules(raw, opts = {}) {
  const text = stripEmoji(raw).replace(/[ \t]+/g, ' ').trim()
  if (!text) return { status: 'none', deals: [] }
  if (NOT_APPROVED.test(text)) return { status: 'not_approved', deals: [] }
  const tot = totalAp(text)
  const found = tot ? [{ carrier: find(CARRIERS, text), ap: tot }] : parseDeals(raw, opts).map(({ carrier, ap }) => ({ carrier, ap }))
  if (!found.length) return { status: 'none', deals: [] }
  const draft = draftOf(text, opts.postedAt ?? Date.now())
  return { status: 'approved', deals: found.map(d => ({ ...d, draft })) }
}

// A carrier as the agent wrote it ("trans", "Moo", "Ethos") → our name for it; unknown names are kept as written.
export function carrierName(s) {
  const t = String(s || '').trim()
  if (!t) return null
  return find(CARRIERS, t) || t.slice(0, 60)
}

// What the Discord #wins line says: "🎉 Roos S. · Mutual of Omaha · $1,440 AP · drafts Jan 3"
export function money(n) {
  const v = Number(n)
  if (!Number.isFinite(v)) return ''
  return '$' + v.toLocaleString('en-US', { minimumFractionDigits: v % 1 ? 2 : 0, maximumFractionDigits: 2 })
}
export function draftWords(day) {
  if (!day || !/^\d{4}-\d{2}-\d{2}$/.test(day)) return null
  const [y, m, d] = day.split('-').map(Number)
  return `drafts ${new Date(Date.UTC(y, m - 1, d)).toLocaleDateString('en-US', { timeZone: 'UTC', month: 'short', day: 'numeric' })}`
}
export function winLine(w) {
  return ['🎉 ' + (w.name || 'Someone'), w.carrier, w.ap ? `${money(w.ap)} AP` : null, draftWords(w.draft)].filter(Boolean).join(' · ')
}
