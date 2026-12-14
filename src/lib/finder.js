// P1171 — the matcher behind search (Ctrl K and the phone Search). Plain words, synonyms, typos and partial words:
// "upload" finds Import leads, "calls" the Dialer, "dialr" the Dialer, "imp" Import leads, "submitted AP" the team's AP.
// No imports on purpose: it runs under node --test and in every shell.

// Words that say nothing about where to go ("open the", "where is my").
const STOP = new Set(['the', 'a', 'an', 'my', 'me', 'to', 'go', 'open', 'show', 'where', 'is', 'how', 'do', 'i', 'of', 'for', 'in', 'on', 'page', 'see', 'find', 'please', 'can', 'what', 'whats', 'and', 'our', 'your', 'get', 'take', 'want'])

// Each line is one idea in the words people use for it. A query word finds an entry through any word on its line.
const GROUPS = [
  'import upload uploads uploaded csv spreadsheet sheet file list lists bring',
  'dialer dial dialing dialler calls call calling ring',
  'text texts texting sms message messages messaging campaign campaigns',
  'billing bill bills money payment payments pay paying card invoice invoices charges charge subscription plan price cost spend',
  'ap premium premiums production submitted sales sold revenue',
  'help support question questions contact stuck faq',
  'dark light theme appearance night mode colours colors',
  'licence license licensed licences licenses npn',
  'hot replies reply transfer transfers live',
  'invite invites recruit onboard hire',
  'signout logout log sign exit',
  'notifications notification alerts alert bell notify',
  'calendar schedule appointments appointment booked bookings meetings',
  'team agents agency downline members',
  'leaderboard ranking rankings rank top podium best',
  'password passcode pw',
  'clients client customers customer policies policy book',
  'leads lead prospects prospect',
  'settings preferences profile account',
  'bug problem report issue broken error',
  'app mobile iphone android download phone',
  'add new create',
  'hours availability shift',
  'overview home dashboard start',
  'activity history log',
  'servicing service',
]
const SYN = new Map()
for (const line of GROUPS) {
  const words = line.split(' ')
  for (const w of words) SYN.set(w, [...new Set([...(SYN.get(w) || []), ...words.filter(x => x !== w)])])
}

// Lower case, accents and punctuation off, single spaces. "Hot leads & live transfers" -> "hot leads live transfers".
export function norm(s) {
  return String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[’']/g, '').replace(/[^a-z0-9$]+/g, ' ').trim()
}
export const tokens = s => norm(s).split(' ').filter(Boolean)
// The words that carry meaning; a query of only stop words keeps them all.
export function queryWords(q) {
  const all = tokens(q)
  const keep = all.filter(w => !STOP.has(w))
  return keep.length ? keep : all
}

// Optimal string alignment distance (a swapped pair counts as one), stopped early past `cap`.
export function typoDistance(a, b, cap = 2) {
  if (Math.abs(a.length - b.length) > cap) return cap + 1
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)])
  for (let j = 1; j <= b.length; j++) d[0][j] = j
  for (let i = 1; i <= a.length; i++) {
    let row = cap + 1
    for (let j = 1; j <= b.length; j++) {
      const c = a[i - 1] === b[j - 1] ? 0 : 1
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + c)
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1)
      row = Math.min(row, d[i][j])
    }
    if (row > cap) return cap + 1
  }
  return d[a.length][b.length]
}

// How well one query word fits one entry word, 0 to 1.
function wordFit(q, t) {
  if (q === t) return 1
  if (t.startsWith(q)) return q.length >= 2 ? 0.86 : 0.45
  const syn = SYN.get(q)
  if (syn) {
    if (syn.includes(t)) return 0.76
    if (q.length >= 3 && syn.some(s => s.length >= 3 && t.startsWith(s))) return 0.66
  }
  // A typo, or a partial word with a typo ("dialr", "improt", "leaderbord"). The first letter has to be right: "next"
  // is not a typo of "text".
  if (q.length >= 4 && q[0] === t[0]) {
    const cap = q.length >= 7 ? 2 : 1
    const d = Math.min(typoDistance(q, t, cap), t.length > q.length ? typoDistance(q, t.slice(0, q.length), cap) : cap + 1)
    if (d <= cap) return d === 1 ? 0.7 : 0.56
  }
  // a typo'd word whose synonym is the entry's word ("uplaod" -> upload -> import)
  if (q.length >= 4) {
    for (const [w, list] of SYN) {
      if (w[0] === q[0] && Math.abs(w.length - q.length) <= 1 && w.length >= 4 && typoDistance(q, w, 1) <= 1 && list.includes(t)) return 0.6
    }
  }
  if (q.length >= 3 && t.includes(q)) return 0.6
  return 0
}

// An entry: { title, sub?, words? (extra plain words), boost? }. Score 0 (no match) to about 1.3.
export function scoreEntry(entry, q) {
  const words = queryWords(q)
  if (!words.length) return 0
  const title = tokens(entry.title)
  const more = [...tokens(entry.sub), ...tokens(entry.words)]
  let sum = 0
  let missed = 0
  for (const w of words) {
    let best = 0
    for (const t of title) best = Math.max(best, wordFit(w, t))
    for (const t of more) best = Math.max(best, wordFit(w, t) * 0.88)
    if (!best) missed++
    sum += best
  }
  // Every meaningful word has to land somewhere; one stray word in a long query is forgiven.
  if (missed && !(words.length >= 3 && missed === 1)) return 0
  let s = sum / words.length
  if (missed) s *= 0.6
  // A title the query covers well beats a long one that shares a word ("dialr": Dialer before Start the Dialer + ...).
  const hit = title.filter(t => words.some(w => wordFit(w, t) >= 0.56)).length
  s += 0.1 * (title.length ? hit / title.length : 0)
  const nt = norm(entry.title)
  const nq = words.join(' ')
  if (nt === nq) s += 0.3
  else if (nt.startsWith(nq)) s += 0.22
  else if (nt.includes(nq)) s += 0.1
  return s + (entry.boost || 0)
}

// The entries that match, best first. `min` drops weak fits.
// (Records use scoreRecord; mixing both in one list is the Palette's job.)
export function rank(entries, q, { min = 0.5, limit = 50 } = {}) {
  const all = entries.map((e, i) => ({ e, s: scoreEntry(e, q), i })).filter(x => x.s >= min)
  // Far weaker than the best fit is noise ("next up" also brushing "text" through a typo): left out.
  const top = all.reduce((m, x) => Math.max(m, x.s), 0)
  return all
    .filter(x => x.s >= top * 0.6)
    .sort((a, b) => b.s - a.s || a.i - b.i)
    .slice(0, limit)
    .map(x => ({ ...x.e, score: x.s }))
}

// People and records (clients, leads, policies): every query word somewhere in the row's text, or the digits of a
// phone number. A name that starts with the query beats one that only contains it.
export function scoreRecord(row, q) {
  const n = norm(q)
  if (!n) return 0
  const hay = norm(row.hay || row.name)
  const name = norm(row.name)
  const digits = n.replace(/\D/g, '')
  if (digits.length >= 3 && digits.length === n.replace(/\s/g, '').length) {
    return String(row.hay || '').replace(/\D/g, '').includes(digits) ? 0.9 : 0
  }
  const words = n.split(' ')
  if (!words.every(w => hay.includes(w))) {
    // one typo in a longer name word still finds the person ("jonh")
    const hw = hay.split(' ')
    if (!words.every(w => hay.includes(w) || (w.length >= 4 && hw.some(t => typoDistance(w, t, 1) <= 1)))) return 0
    return 0.62
  }
  if (name.startsWith(n)) return 1.05
  if (name.split(' ').some(t => t.startsWith(words[0]))) return 0.95
  return 0.8
}

// Recent searches, newest first, five at most, no repeats (case ignored).
export function addRecent(list, q, max = 5) {
  const t = String(q || '').trim()
  if (t.length < 2) return list || []
  return [t, ...(list || []).filter(x => x.toLowerCase() !== t.toLowerCase())].slice(0, max)
}
