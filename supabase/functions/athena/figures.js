// athena — P1235: her numbers, each one said as what it is ("900 of 1,200 Dialer minutes left this week"), so a used number can
// never be read as what's left. Built from the same functions the portal's pages read. Nothing here is worked out by the AI.
import { plain, dayWord, whenWord, wall } from './desk.js'
import { listStatus, REMOVED_LABEL, peopleWords, PAY_GRID, PAY_SEES, payGrid, payName, payNo, payOut, paySelf, paySelfWord, payTop, payWho, payWhy } from './portal.js'

const n = v => Number(v || 0).toLocaleString('en-US')
export const usd = c => { const d = Number(c || 0) / 100; return `$${d.toLocaleString('en-US', { minimumFractionDigits: d % 1 ? 2 : 0, maximumFractionDigits: 2 })}` }
const s = (k, one, many = `${one}s`) => `${n(k)} ${Number(k) === 1 ? one : many}`
const left = (used, inc, what) => `${n(Math.max(0, inc - used))} of ${n(inc)} ${what} left this week (${n(used)} used${used > inc ? `, ${n(used - inc)} over` : ''})`
const on = (iso, tz) => (iso ? dayWord(String(iso).length > 10 ? wall(iso, tz) : iso) : null)
const tidy = o => Object.fromEntries(Object.entries(o).filter(([, v]) => v != null && v !== '' && !(Array.isArray(v) && !v.length)))
const PLAN = { active: 'on', past_due: 'on, but the last payment didn’t go through', canceling: 'canceling at the end of the week', paused: 'paused', ended: 'off' }

function weekly(b, tz) {   // the Dialer + Text plan, from my_dialer().subscription or my_bills().weekly
  if (!b) return { dialer_and_text_plan: 'They don’t have the weekly Dialer + Text plan' }
  const end = on(b.period_end, tz)
  return tidy({ dialer_and_text_plan: `${PLAN[b.status] || plain(b.status, 40)}, ${usd(b.price_cents)} a week`,
    next_weekly_charge: b.status === 'active' && end ? `${usd(b.next_cents ?? b.price_cents)} on ${end}${b.extra_cents ? ` (${usd(b.price_cents)} for the plan and ${usd(b.extra_cents)} for extra use)` : ''}` : null,
    week_ends: end, extra_dialer_time: b.overage_cents_per_hour ? `${usd(b.overage_cents_per_hour)} an hour past the included minutes` : null, paid_by: b.team_pays ? 'their team pays this one' : null })
}
export function dialer(d, tz) {
  const t = (x, when) => x && tidy({ [`dialer_${when}`]: `${s(x.dials, 'call')} made, ${n(x.connects)} picked up, ${n(x.sold)} sold`, [`campaign_texts_${when}`]: `${s(x.texts_sent, 'text')} sent, ${s(x.replies, 'reply', 'replies')}` })
  return tidy({ calling: d?.live ? 'the Dialer is on' : 'the Dialer isn’t on in Ohvara yet', ...weekly(d?.subscription, tz),
    dialer_minutes: d?.subscription && d.usage?.included ? left(d.usage.minutes || 0, d.usage.included, 'Dialer minutes') : null,
    texts: d?.subscription && d.texts?.included ? left(d.texts.sent || 0, d.texts.included, 'campaign texts') : null,
    ready: `${peopleWords(d?.ready || 0)} ready to call now`, session: d?.session ? 'a calling session is running' : 'no calling session is running', their_cell: d?.cell ? 'on file' : 'not on file',
    ...t(d?.today, 'today'), ...t(d?.month, 'last_30_days') })
}
export function bills(b, tz) {
  const m = b?.monthly
  return { ...weekly(b?.weekly, tz), ...(m?.items?.length ? tidy({ monthly_bill: `${usd(m.total_cents)} a month: ${m.items.map(i => `${plain(i.label, 60)} ${usd(i.cents)}${i.ending ? ' (ending)' : ''}`).join(', ')}`, next_monthly_charge: m.next ? `${usd(m.total_cents)} on ${on(m.next, tz)}` : null }) : { monthly_bill: 'no monthly bill' }),
    not_here: 'Past charges and nightly lead spend are on the Billing page' }
}
export function results(d) {
  const w = (x, days) => (x ? { fresh_leads: `${s(x.leads, 'Fresh lead')} came in, last ${days} days`, booked: `${n(x.booked)} of those booked`, live_calls: `${s(x.transfers, 'live call')} connected`, spent: `${usd(x.spent_cents)} lead spend, last ${days} days` } : undefined)
  return { last_7_days: w(d?.d7, 7), last_30_days: w(d?.d30, 30), only: 'Fresh leads only. Campaign results are under campaigns and weeks.' }
}
export const weeks = l => ({ campaign_weeks: (l || []).slice(-8).map(w => `Week of ${dayWord(w.week)}: ${s(w.texts, 'text')} sent, ${s(w.replies, 'reply', 'replies')}, ${s(w.hot, 'hot lead')}, ${s(w.dials, 'call')} made, ${n(w.connects)} picked up, ${n(w.booked)} booked, ${s(w.minutes, 'Dialer minute')} used`) })
// P1243: the person's own Pay page, this month and next (my_pay answers for whoever is asking, never for somebody else). Every number is
// the page's; a deal without one says why, and she never fills it in.
export function pay(d, next) {
  if (!d) return { pay_page: 'Not on for their team, so there is nothing here about pay.' }
  const m = v => usd(Math.round(Number(v || 0) * 100)); const near = i => `${payName(i)}${i.kind !== 'override' && i.first ? `, ${plain(i.carrier, 40)}` : ''}`
  const all = [...new Map([...(d.items || []), ...(next?.items || [])].map(i => [i.key, i])).values()].filter(i => i.state !== 'twice'); const has = how => all.filter(i => i.how === how).sort((a, b) => String(a.pay).localeCompare(String(b.pay)))
  const word = iso => new Date(`${iso}T12:00Z`).toLocaleDateString('en-US', { month: 'long', timeZone: 'UTC' }); const now = d.me?.now; const open = x => (Number(x.sums.unchecked) > 0 ? `. ${m(x.sums.unchecked)} of that isn’t checked against real payments yet` : '')
  // P1284: what a number is worth goes with it: straight from the grid, or stopped at the most Eterna pays on one policy.
  const why = i => [payWhy(i), payGrid(i) && PAY_GRID.replace(/^F/, 'f'), payTop(i)?.replace(/\.$/, '')].filter(Boolean).join('; '); const r = d.real || {}
  return tidy({ this_month: `${word(d.month)}: ${m(d.sums.paid)} paid so far, and about ${m(d.sums.expected)} more expected (an estimate)${open(d)}`, next_month: next && `${word(next.month)}: about ${m(next.sums.expected)} expected so far (an estimate)${open(next)}`,
    comp_level: now ? `${now.level}, ${plain(now.program, 20)}, ${now.by === 'eterna' ? 'from Eterna' : 'they picked it'}${d.me.ask ? `. Eterna shows ${Number(d.me.eterna?.level)} now: they can use it on the Pay page` : ''}` : 'not put in yet, so nothing can be worked out: they pick it on the Pay page',
    coming: has('expected').slice(0, 15).map(i => `${near(i)}: about ${m(i.amt)} around ${dayWord(i.pay)} (${why(i)}${i.owed ? `, after ${m(i.owed)} goes to what they owe` : ''})`),
    paid_by_the_carrier_itself: paySelf({ items: all }).slice(0, 8).map(i => `${near(i)}: ${paySelfWord(i, true)}`),
    should_be_in_by_now: has('late').slice(0, 8).map(i => `${near(i)}: about ${m(i.amt)}, expected ${dayWord(i.pay)}. They can say if it paid on the Pay page`),
    paid: (d.paid || []).filter(p => p.on.slice(0, 7) === d.month.slice(0, 7)).slice(-10).map(p => `${near(p)}: ${m(p.amt)} ${p.entry === 'chargeback' ? 'taken back' : 'paid'} ${dayWord(p.on)}`),
    no_number: has('unsure').slice(0, 10).map(i => { const n = payNo(i); return `${near(i)}: ${n ? n.join('. ').replace('?.', '?') : 'the first draft day is missing'}` }), dropped_out: has('out').slice(0, 8).map(i => `${near(i)}: ${payOut(i, d.today)}, not counted any more`),
    eterna_balance: r.here && r.balance != null ? `${m(r.balance)}${r.reserve != null ? `, reserve ${m(r.reserve)}` : ''}${Number(r.debt) > 0 ? `, they owe carriers ${m(r.debt)}` : ''}` : 'not here: Eterna keeps their balance and reserve, they see both when they sign in there',
    payments_from_eterna: !r.open ? null : !r.yes ? 'off: they turned them off on the Pay page, and can turn them on again there' : r.here ? 'on: what Eterna paid them comes in once a day. They can turn it off on the Pay page' : 'on, but nothing has come in yet',
    who_sees_this: `${PAY_SEES[payWho(d)].replace(/^You /, 'Them ').replace(/^Only you/, 'Only them').replace(/\byour\b/g, 'their')} If somebody at Ohvara opens it to help, they give a reason and it’s listed under How this works. ${d.looks?.length ? `Opened ${d.looks.length === 1 ? 'once' : `${d.looks.length} times`} so far` : 'Nobody has opened it'}`,
    remember: 'Anything not paid yet is an estimate. Eterna and the carriers pay them, Ohvara doesn’t.' })
}
export function campaign(l, tz) {
  const p = l.progress || {}; const total = p.total || l.callable; const has = k => p[k] != null
  return tidy({ name: plain(l.name, 80), status: listStatus(l)[1], how: { texts: 'texts only', dialer: 'calls only', both: 'calls and texts' }[l.mode], list: `${peopleWords(l.callable || 0)} can be contacted, out of ${n(l.uploaded)} uploaded`,
    left_out: Object.entries(l.removed || {}).filter(([, v]) => v).map(([k, v]) => `${n(v)}: ${REMOVED_LABEL[k] || k}`),
    so_far: [has('texted') && `${n(p.texted)} of ${n(total)} texted`, has('replied') && `${n(p.replied)} replied`, has('hot') && `${n(p.hot)} became hot leads`, has('booked') && `${n(p.booked)} booked`, p.stop && `${n(p.stop)} asked to stop`, has('remaining') && `${n(p.remaining)} still being worked`, l.dialer?.dialed && `${s(l.dialer.dialed, 'call')} made, ${n(l.dialer.connected)} picked up`].filter(Boolean),
    first_texts: l.starts_at ? whenWord(wall(l.starts_at, tz)) : null, why_paused: plain(l.pause_reason, 200) })
}
