// P1243 — the Pay page's words and calendar, pure (node --test reads it). The numbers come from my_pay (394_p1243_pay.sql), which works
// out every estimate; nothing here does pay math, it only adds up what a day already has. `d` is my_pay's answer for one month.
export const VIEWS = [{ key: 'sold', label: 'Submitted' }, { key: 'draft', label: 'Drafts' }, { key: 'pay', label: 'Estimated pay', short: 'Estimated' }, { key: 'paid', label: 'Paid' }]
export const LEVELS = Array.from({ length: 20 }, (_, i) => 50 + i * 5)
export const PROGRAMS = ['Limitless', 'Spark', 'Spark+', 'SparkX', 'Not sure']
const MON = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']
const at = iso => { const [y, m, d] = iso.split('-').map(Number); return { y, m, d } }
export const monthWord = iso => { const { y, m } = at(iso); return `${MON[m - 1]} ${y}` }
export const shiftMonth = (iso, by) => { const { y, m } = at(iso), t = y * 12 + m - 1 + by; return `${Math.floor(t / 12)}-${String((t % 12) + 1).padStart(2, '0')}-01` }
export const firstOf = iso => `${iso.slice(0, 7)}-01`
export const dayWord = (iso, today) => { const { y, m, d } = at(iso); return iso === today ? 'today' : `${MON[m - 1].slice(0, 3)} ${d}${today && y !== at(today).y ? `, ${y}` : ''}` }
export const longDay = iso => new Date(`${iso}T12:00:00Z`).toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric', timeZone: 'UTC' })
export const money = n => `${n < 0 ? '-' : ''}$${Math.abs(Number(n) || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
export const whole = n => `${n < 0 ? '-' : ''}$${Math.round(Math.abs(Number(n) || 0)).toLocaleString('en-US')}`
// On a day's tile: never wider than "$12.3k", and on a narrow one never wider than "$1.9k". The day itself has the exact number.
export const tile = (n, narrow) => { const a = Math.abs(Number(n) || 0), s = n < 0 ? '-' : ''; if (narrow && a >= 999.5) return `${s}$${(a / 1000).toLocaleString('en-US', { maximumFractionDigits: a < 9950 && !s ? 1 : 0 })}k`; return a < 9999.5 ? `${s}$${Math.round(a).toLocaleString('en-US')}` : `${s}$${(a / 1000).toLocaleString('en-US', { maximumFractionDigits: a < 99950 ? 1 : 0 })}k` }
const pctWord = n => `${Number(Number(n).toFixed(1))}%`

const own = i => i.kind !== 'override'
const live = i => i.state !== 'twice'
export const isOut = i => i.how === 'out'
// { '2026-12-16': { n: what the tile says, rows, soft (nothing to add up, only deals we can't estimate) } } for one view.
export function daysOf(d, view) {
  const out = {}, add = (day, n, row) => { if (!day) return; const x = (out[day] = out[day] || { n: 0, rows: [], soft: true }); x.rows.push(row); if (n != null) { x.n += n; x.soft = false } }
  if (view === 'paid') for (const p of d?.paid || []) add(p.on, Number(p.amt), p)
  else for (const i of (d?.items || []).filter(live)) {
    if (view === 'sold') { if (own(i)) add(i.sold, i.ap ?? null, i) }
    else if (view === 'draft') { if (own(i) && !isOut(i)) add(i.draft, i.ap ?? null, i) }
    else if (['expected', 'late'].includes(i.how)) add(i.pay, Number(i.amt), i)
    else if (i.how === 'unsure' && i.pay) add(i.pay, null, i)
  }
  return out
}
// The months there's anything to show for: two years back, a year ahead.
export const farMonth = (month, today) => { const a = at(month), b = at(today), n = (a.y - b.y) * 12 + a.m - b.m; return { first: n <= -24, last: n >= 12 } }
export const inMonth = (iso, month) => !!iso && iso.slice(0, 7) === month.slice(0, 7)
export function totalOf(d, view, month) {
  let n = 0, count = 0
  for (const [day, x] of Object.entries(daysOf(d, view))) if (inMonth(day, month)) { n += x.n; count += x.rows.length }
  return { n: Math.round(n * 100) / 100, count }
}
export const deals = (n, one = 'policy', many = 'policies') => `${n} ${n === 1 ? one : many}`

export const nameOf = i => (i.kind === 'override' ? (i.who ? `Your override on ${i.who}` : 'Override') : i.first ? `${i.first}${i.last1 ? ` ${i.last1}.` : ''}` : i.carrier || 'A deal')
export const factsOf = i => [i.kind !== 'override' && !i.first ? null : i.carrier, i.product, i.ap ? `${whole(i.ap)} AP` : null].filter(Boolean).join(' · ')
// "80% comp, 9 months up front, 10% held in reserve"
export function whyOf(i) {
  const e = i.est; if (!e) return null
  const held = Number(e.hold_pct) ? `, ${pctWord(e.hold_pct)} held in reserve` : ''
  if (e.of === 'ap') return `${pctWord(e.pct)} of their AP${held}`
  const months = Number(e.adv) * 0.12, up = e.how === 'monthly' ? 'one month at a time' : Math.abs(months - Math.round(months)) < 0.02 ? `${Math.round(months)} months up front` : `${pctWord(e.adv)} of the year up front`
  return `${pctWord(e.pct)} comp, ${up}${held}`
}
const posted = i => /^o?w:/.test(i.key || '')
const NO = {
  nocar: i => (posted(i) ? ['Which carrier is it?', 'The WhatsApp post didn’t say.'] : ['Which carrier is it?', 'Add it on the lead, then it’s worked out here.']),
  ap: i => ['No AP on this one', posted(i) ? 'The WhatsApp post didn’t say.' : i.eterna ? 'Eterna doesn’t show it yet.' : 'Add the AP on the lead, then it’s worked out here.'],
  level: () => ['Add your comp level', 'Then this one is worked out.'],
  product: i => ['Which product is it?', i.said ? `You called it “${i.said}”. Pick it from the list and it’s worked out.` : 'Pick it once and it’s worked out.'],
  carrier: (i, fit) => ['We can’t estimate this one yet', fit?.note || `We haven’t checked enough real ${i.carrier || ''} payments.`.replace('  ', ' ')],
  big: () => ['We can’t estimate this one yet', 'It’s bigger than any we’ve checked, and Eterna stops paying up front at a limit.'],
  rate: () => ['We can’t estimate this one yet', 'That product isn’t in Eterna’s grid at your comp level.'],
  override: () => ['We can’t estimate this one', 'This override is the gap between two comp levels, and we don’t show anybody’s level.'],
}
// Why there's no number: [title, more]. A deal that already paid needs no number.
export const noOf = (i, fits = []) => (i.no && i.how !== 'paid' ? (NO[i.no] || NO.carrier)(i, fits.find(f => f.carrier === i.carrier)) : null)
const BAD = { declined: 'Declined', canceled: 'Canceled', lapsed: 'Lapsed', back: 'Charged back' }
export const outWord = (i, today) => `${BAD[i.state] || 'Fell through'}${i.on ? ` ${dayWord(i.on, today)}` : ''}`
// When it should land, said as what it is.
export function whenOf(i, d) {
  if (!i.draft) return 'Add the first draft day to see when.'
  const t = d.today, past = i.pay < t
  if (i.how === 'paid') return null
  return `First draft ${dayWord(i.draft, t)}. ${past ? 'It should have landed' : 'It should land'} about ${dayWord(i.pay, t)}, the next working day after Eterna’s slip${d.timing?.sure ? '' : '. That day is our best guess for now'}.`
}
export const slow = (i, d) => i.how === 'late' || (i.how === 'expected' && i.pay <= d.today)

// What needs an answer from them, most useful first. A deal is only asked about when the answer would change something, so one we can't
// estimate anyway is in unsureOf instead, never in both.
export function asksOf(d) {
  const l = (d?.items || []).filter(i => live(i) && !isOut(i) && i.how !== 'paid')
  const late = l.filter(i => i.how === 'late'), product = l.filter(i => own(i) && i.no === 'product'), draft = l.filter(i => own(i) && i.est && !i.draft)
  return [...late.map(i => ({ i, ask: 'late' })), ...product.map(i => ({ i, ask: 'product' })), ...draft.map(i => ({ i, ask: 'draft' }))]
}
export const outsOf = d => (d?.items || []).filter(i => live(i) && isOut(i)).sort((a, b) => String(b.on).localeCompare(String(a.on)))
export const unsureOf = d => (d?.items || []).filter(i => live(i) && own(i) && i.how === 'unsure' && ['carrier', 'big', 'rate', 'ap', 'nocar'].includes(i.no))
// P1283: when most of what's still open is with carriers we can't estimate yet, the page says which ones once, at the top. With no deal
// at all yet it says it too: that's somebody's first look. null = no need.
export function coverOf(d) {
  const open = (d?.items || []).filter(i => live(i) && own(i) && !isOut(i) && i.how !== 'paid'), no = open.filter(i => i.how === 'unsure' && i.no === 'carrier'), ok = (d?.fit || []).filter(f => f.ok).map(f => f.carrier)
  if (!(d?.items || []).length && ok.length) { const rest = d.fit.filter(f => !f.ok).map(f => f.carrier); return rest.length ? { n: 0, of: 0, have: ok, coming: rest } : null }
  if (no.length < 2 || no.length * 2 <= open.length) return null
  const n = {}; for (const i of no) if (i.carrier) n[i.carrier] = (n[i.carrier] || 0) + 1
  return { n: no.length, of: open.length, have: ok, coming: Object.keys(n).sort((a, b) => n[b] - n[a] || a.localeCompare(b)) }
}
export const listOf = l => (l.length < 2 ? l.join('') : `${l.slice(0, -1).join(', ')} and ${l[l.length - 1]}`)
export const twiceOf = d => (d?.items || []).filter(i => i.state === 'twice')
// "Mutual of Omaha · 100% on 10 real payments"
export const fitWord = f => (f.n ? `${pctWord(f.close)} close on ${f.n} real ${f.n === 1 ? 'payment' : 'payments'}` : 'No real payments checked yet')
export const paidWord = (p, today) => [p.entry === 'chargeback' ? 'Eterna took this back' : p.entry === 'monthly' ? 'One month' : null, p.by === 'me' ? 'You said it paid' : p.slip ? `Eterna’s slip ${dayWord(p.slip, today)}` : null,
  Number(p.held) > 0 ? `${money(p.held)} went to your reserve` : null, p.said && p.entry !== 'chargeback' ? `we’d said ${money(p.said)}` : null, p.fell && p.entry !== 'chargeback' ? `${outWord(p.fell, today)}, so Eterna may take some of it back` : null].filter(Boolean).join(' · ')
