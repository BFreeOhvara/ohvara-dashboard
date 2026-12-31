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
export const cash = n => (Math.abs(Number(n) || 0) % 1 ? money(n) : whole(n))   // "$891", or "$714.42" when there are cents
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

// them = somebody else is looking at the page, so nothing on it talks to that person. 'none' = and that person has no Ohvara account, so there's nothing they could have done here.
export const nameOf = (i, them) => (i.kind === 'override' ? (i.who ? `${them ? 'Their' : 'Your'} override on ${i.who}` : 'Override') : i.first ? `${i.first}${i.last1 ? ` ${i.last1}.` : ''}` : i.carrier || 'A deal')
export const factsOf = i => [i.kind !== 'override' && !i.first ? null : i.carrier, i.product, i.ap ? `${whole(i.ap)} AP` : null].filter(Boolean).join(' · ')
// P1286: the math in one line, with the deal's own numbers: "$1,200 a year x 110% for this product x 75% up front, less 10% held = $891". The agent and their
// Team Leader read the same one.
export function whyOf(i) {
  const e = i.est; if (!e) return null
  const held = Number(e.hold_pct) ? `, less ${pctWord(e.hold_pct)} held` : '', is = ` = ${cash(e.net)}`
  if (e.of === 'ap') return `${cash(i.ap)} AP x ${pctWord(e.pct)}${held}${is}`
  const up = e.how === 'monthly' ? ', paid over 12 months' : ` x ${pctWord(e.adv)} up front${e.top ? `, ${whole(e.gross)} at most on one policy` : ''}`
  return `${cash(i.ap)} a year x ${pctWord(e.pct)} for this product${up}${held}${is}${e.how === 'monthly' ? ' a month' : ''}`
}
const posted = i => /^o?w:/.test(i.key || '')
const NO = {
  nocar: (i, them) => [them ? 'No carrier yet' : 'Which carrier is it?', posted(i) ? 'The WhatsApp post didn’t say.' : them ? 'It isn’t on the lead.' : 'Add it on the lead, then it’s worked out here.'],
  ap: (i, them) => ['No AP on this one', posted(i) ? 'The WhatsApp post didn’t say.' : i.eterna ? 'Eterna doesn’t show it yet.' : them ? 'It isn’t on the lead.' : 'Add the AP on the lead, then it’s worked out here.'],
  level: (i, them) => (them ? ['No comp level yet', them === 'none' ? 'Eterna hasn’t shown us one.' : 'They haven’t picked one, and none came from Eterna.'] : ['Add your comp level', 'Then this one is worked out.']),
  product: (i, them) => them ? ['No product yet', !i.said ? (them === 'none' ? 'Eterna doesn’t show it yet.' : 'They haven’t picked it.') : `${i.said_by === 'eterna' ? 'Eterna calls it' : 'They called it'} “${i.said}”${i.choices ? ', and that fits more than one' : them === 'none' ? ', and its comp grid has another name for it' : ''}.${them === 'none' ? '' : ' They haven’t picked it yet.'}`] : ['Which product is it?', i.choices ? `${i.said_by === 'eterna' ? 'Eterna calls it' : 'You called it'} “${i.said}”, and that fits more than one. Pick yours once.` : !i.said ? 'Pick it once and it’s worked out.'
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
// Who can see this page (said since P1284, and so since P1286). A Team Leader never sees another one's, and nobody opens the owner's.
export const whoOf = d => (d?.owner ? 'owner' : d?.leader ? 'leader' : 'member')
export const SEES = { member: 'You and your Team Leaders can see this page. They don’t see your balance or reserve.', leader: 'Nobody on your team can see this page.', owner: 'Only you can see this page.' }
export const SEES_LEVEL = { member: 'You and your Team Leaders can see it here.', leader: 'Nobody on your team can see it here.', owner: 'Only you can see it here.' }
export const SEES_WHAT = { member: 'You, your Team Leaders and Ohvara’s owner. They see your comp level, deals, products and payments, not your balance or reserve.', leader: 'Only you. Nobody on your team, and no other Team Leader.', owner: 'Only you.' }
export const SEES_THEM = { member: 'They, their Team Leaders and Ohvara’s owner. Only the agent sees the balance and reserve.', leader: 'Only they do. Nobody on their team, and no other Team Leader.' }
// P1286: a leader's copy (pay_agent). What it leaves out is said on every page of it, the same words for everybody: said only when it's true, it would give away that they owe.
export const LEAD_NOTE = 'This is before anything they may owe, and without payments that aren’t about a deal. So their own total can be different.'
export const SEES_LEAD = d => `${d.account ? 'They, their Team Leaders' : 'Only their Team Leaders'} and Ohvara’s owner. You don’t see what they owe, their balance or reserve, their clients’ names or policy numbers.${d.account ? ' Their own page says you can see this.' : ' They don’t have an Ohvara account.'}`
export const leadFoot = d => (d.account ? 'They have this page too, and know you can see it.' : 'They don’t have an Ohvara account, so this is what Eterna shows.')
export const levelLine = (now, them) => (now ? `Comp level ${now.level}${now.program && now.program !== 'Not sure' ? ` on ${now.program}` : ''}, ${now.by === 'eterna' ? 'from Eterna' : `picked by ${them ? 'them' : 'you'}`}.` : 'No comp level yet, so nothing can be worked out.')
export const realLine = d => (d.real?.here ? `What Eterna paid them is in${d.real.day ? `, last read ${dayWord(d.real.day, d.today)}` : ''}.` : `What Eterna paid them isn’t here yet.${d.account ? ' Paid is only what they marked themselves.' : ''}`)
// The math in one line. Month by month there's nothing up front, so no limit on it either.
export const mathWord = (d, them) => { const y = them ? 'their' : 'your', most = d.timing?.limit; return `${them ? 'Their' : 'Your'} AP, times the comp ${y} level gets on that product, ${d.me?.how === 'monthly' ? 'one month at a time' : `times the part of the year Eterna pays up front${most ? ` (${whole(most)} at most on one policy)` : ''}`}, less what goes to ${y} reserve.` }
// The app and Eterna's grid may write a carrier longer or shorter: "Fidelity Life", "Fidelity Life Association".
export const sameCarrier = (a, b) => { const f = s => String(s || '').toLowerCase().replace(/[^a-z]/g, ''), x = f(a), y = f(b); return !!x && !!y && (x.startsWith(y) || y.startsWith(x)) }
export const paidWord = (p, today, them) => [p.entry === 'chargeback' ? 'Eterna took this back' : p.entry === 'monthly' ? 'One month' : null, p.by === 'me' ? `${them ? 'They' : 'You'} said it paid` : p.slip ? `Eterna’s slip ${dayWord(p.slip, today)}` : null,
  Number(p.held) > 0 ? `${money(p.held)} went to ${them ? 'their' : 'your'} reserve` : null, p.said && p.entry !== 'chargeback' ? `we’d said ${money(p.said)}` : null, p.fell && p.entry !== 'chargeback' ? `${outWord(p.fell, today)}, so Eterna may take some of it back` : null].filter(Boolean).join(' · ')
