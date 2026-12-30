// P1243 — the Pay page's words and calendar, pure (node --test reads it). The numbers come from my_pay (394_p1243_pay.sql,
// 413_p1284_pay_from_eterna.sql), which works out every estimate; nothing here does pay math, it only adds up what a day already has.
// `d` is my_pay's answer for one month.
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
export const isGrid = i => !!i.est?.grid                      // straight from Eterna's comp grid: no real payment has checked it yet
// { '2026-12-16': { n: what the tile says, rows, soft (nothing to add up, only deals we can't estimate), grid (none of it is checked yet) } } for one view.
export function daysOf(d, view) {
  const out = {}, add = (day, n, row) => { if (!day) return; const x = (out[day] = out[day] || { n: 0, rows: [], soft: true, grid: view === 'pay' }); x.rows.push(row); if (n != null) { x.n += n; x.soft = false; if (!isGrid(row)) x.grid = false } }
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

// them = an admin is looking at somebody's page to help, so nothing on it talks to that person.
export const nameOf = (i, them) => (i.kind === 'override' ? (i.who ? `${them ? 'Their' : 'Your'} override on ${i.who}` : 'Override') : i.first ? `${i.first}${i.last1 ? ` ${i.last1}.` : ''}` : i.carrier || 'A deal')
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
  nocar: (i, them) => [them ? 'No carrier yet' : 'Which carrier is it?', posted(i) ? 'The WhatsApp post didn’t say.' : them ? 'It isn’t on the lead.' : 'Add it on the lead, then it’s worked out here.'],
  ap: (i, them) => ['No AP on this one', posted(i) ? 'The WhatsApp post didn’t say.' : i.eterna ? 'Eterna doesn’t show it yet.' : them ? 'It isn’t on the lead.' : 'Add the AP on the lead, then it’s worked out here.'],
  level: (i, them) => (them ? ['No comp level yet', 'They haven’t picked one, and none came from Eterna.'] : ['Add your comp level', 'Then this one is worked out.']),
  product: (i, them) => them ? ['No product yet', !i.said ? 'They haven’t picked it.' : `${i.said_by === 'eterna' ? 'Eterna calls it' : 'They called it'} “${i.said}”${i.choices ? ', and that fits more than one' : ''}. They haven’t picked it yet.`] : ['Which product is it?', i.choices ? `${i.said_by === 'eterna' ? 'Eterna calls it' : 'You called it'} “${i.said}”, and that fits more than one. Pick yours once.` : !i.said ? 'Pick it once and it’s worked out.'
    : i.said_by === 'eterna' ? `Eterna calls it “${i.said}”, and its comp grid has another name for it. Pick it once and it’s worked out.` : `You called it “${i.said}”. Pick it from the list and it’s worked out.`],
  less: () => ['No number on this one', 'Eterna has paid less than its own grid on these, so we don’t guess.'],
  more: () => ['No number on this one', 'Eterna has paid more than its own grid on these, so we don’t guess.'],
  shared: (i, them) => ['No number on this one', `Another agent is on it too, and we don’t know ${them ? 'their' : 'your'} part.`],
  carrier: i => ['No number on this one', `${i.carrier || 'That carrier'} isn’t in Eterna’s comp grid.`],
  rate: (i, them) => ['No number on this one', `That product isn’t in Eterna’s comp grid at ${them ? 'their' : 'your'} level.`],
  override: () => ['We can’t estimate this one', 'This override is the gap between two comp levels, so it isn’t worked out here.'],
}
// Why there's no number: [title, more]. A deal that already paid needs no number.
export const noOf = (i, them) => (i.no && i.how !== 'paid' ? (NO[i.no] || NO.carrier)(i, them) : null)
// P1284: what a number is worth, next to it. Checked ones say nothing: that's the normal case.
export const GRID_WORD = 'From Eterna’s comp grid, not checked yet'
export const topWord = i => (i.est?.top ? `Eterna pays ${whole(i.est.gross)} at most up front on one policy.` : null)
// A carrier that pays its agents itself: the year's amount, on its own deal only. Never in a day or a total, so it has no day either.
export const selfWord = (i, them) => `About ${whole(i.self.year)} for the year. ${i.carrier} pays ${them ? 'them' : 'you'} itself, so we don’t know when.`
const BAD = { declined: 'Declined', canceled: 'Canceled', lapsed: 'Lapsed', back: 'Charged back' }
export const outWord = (i, today) => `${BAD[i.state] || 'Fell through'}${i.on ? ` ${dayWord(i.on, today)}` : ''}`
// When it should land, said as what it is.
export function whenOf(i, d, them) {
  if (!i.draft) return i.how === 'self' ? null : them ? 'No first draft day yet.' : 'Add the first draft day to see when.'
  const t = d.today
  if (i.how === 'paid') return null
  if (i.how === 'self' || !i.pay) return `First draft ${dayWord(i.draft, t)}.`   // a carrier that pays them itself has no pay day, whatever else is missing
  const past = i.pay < t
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
export const unsureOf = d => (d?.items || []).filter(i => live(i) && own(i) && i.how === 'unsure' && ['carrier', 'less', 'more', 'shared', 'rate', 'ap', 'nocar'].includes(i.no))
export const selfOf = d => (d?.items || []).filter(i => live(i) && i.how === 'self')
// P1283, P1284: where the numbers come from, said once at the top: on somebody's first look (no deal at all yet), and while something that's
// still open isn't checked. null = no need. have = the carriers whose real payments matched.
export function coverOf(d) {
  const fit = d?.fit || []; if (!fit.some(f => f.grid)) return null
  if (d.any !== false && !(d.items || []).some(i => live(i) && own(i) && !isOut(i) && i.how !== 'paid' && isGrid(i))) return null
  return { have: fit.filter(f => f.ok).map(f => f.carrier) }
}
export const listOf = l => (l.length < 2 ? l.join('') : `${l.slice(0, -1).join(', ')} and ${l[l.length - 1]}`)
export const twiceOf = d => (d?.items || []).filter(i => i.state === 'twice')
// "Mutual of Omaha · 100% on 10 real payments"
export const fitWord = f => (f.n ? `${pctWord(f.close)} close on ${f.n} real ${f.n === 1 ? 'payment' : 'payments'}` : 'No real payments checked yet')
// How a carrier stands in "How close we come": checked | grid (its number says so) | fails | self | none.
export const standOf = f => (f.self ? 'self' : f.ok ? 'checked' : f.fails ? 'fails' : f.grid ? 'grid' : 'none')
export const standWord = (f, them) => ({ checked: () => `Checked. ${fitWord(f)}`, fails: () => `Eterna has paid ${f.fails} than its own grid on these, so we don’t guess. ${fitWord(f)}`, self: () => `It pays ${them ? 'them' : 'you'} itself, so a deal shows the year, not a pay day`,
  grid: () => `${GRID_WORD}${f.n ? `. ${fitWord(f)} so far` : ''}`, none: () => 'Not in Eterna’s comp grid' })[standOf(f)]()
// Who can see this page, said from the first day (P1284), before a leader really can. A Team Leader never sees another one's, and nobody opens the owner's.
export const whoOf = d => (d?.owner ? 'owner' : d?.leader ? 'leader' : 'member')
export const SEES = { member: 'You and your Team Leaders can see this page. They don’t see your balance or reserve.', leader: 'Nobody on your team can see this page.', owner: 'Only you can see this page.' }
export const SEES_LEVEL = { member: 'You and your Team Leaders can see it here.', leader: 'Nobody on your team can see it here.', owner: 'Only you can see it here.' }
export const SEES_WHAT = { member: 'You and your Team Leaders. They see your comp level, deals, products and payments, not your balance or reserve.', leader: 'Only you. Nobody on your team, and no other Team Leader.', owner: 'Only you.' }
export const SEES_THEM = { member: 'They and their Team Leaders. The leaders see the comp level, deals, products and payments, not the balance or reserve.', leader: 'Only they do. Nobody on their team, and no other Team Leader.' }
// The math in one line. Month by month there's nothing up front, so no limit on it either.
export const mathWord = (d, them) => { const y = them ? 'their' : 'your', most = d.timing?.limit; return `${them ? 'Their' : 'Your'} AP, times the comp ${y} level gets on that product, ${d.me?.how === 'monthly' ? 'one month at a time' : `times the part of the year Eterna pays up front${most ? ` (${whole(most)} at most on one policy)` : ''}`}, less what goes to ${y} reserve.` }
// The app and Eterna's grid may write a carrier longer or shorter: "Fidelity Life", "Fidelity Life Association".
export const sameCarrier = (a, b) => { const f = s => String(s || '').toLowerCase().replace(/[^a-z]/g, ''), x = f(a), y = f(b); return !!x && !!y && (x.startsWith(y) || y.startsWith(x)) }
export const paidWord = (p, today, them) => [p.entry === 'chargeback' ? 'Eterna took this back' : p.entry === 'monthly' ? 'One month' : null, p.by === 'me' ? `${them ? 'They' : 'You'} said it paid` : p.slip ? `Eterna’s slip ${dayWord(p.slip, today)}` : null,
  Number(p.held) > 0 ? `${money(p.held)} went to ${them ? 'their' : 'your'} reserve` : null, p.said && p.entry !== 'chargeback' ? `we’d said ${money(p.said)}` : null, p.fell && p.entry !== 'chargeback' ? `${outWord(p.fell, today)}, so Eterna may take some of it back` : null].filter(Boolean).join(' · ')
