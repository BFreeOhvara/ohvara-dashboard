import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { Check, ChevronDown, CircleDashed, CircleX, Landmark, Lock, SlidersHorizontal } from 'lucide-react'
import { Chip, Drawer, Empty, Field, Seg, Switch, useNote } from './kit'
import { Select } from './Select'
import { LogoWait } from '../components/shared/Loader'
import { PageError } from '../components/shared/PageError'
import { monthGrid, trimGrid } from './m/appModel'
import { whyNot } from '../lib/saveWords.js'
import { asksOf, coverOf, dayWord, daysOf, deals, factsOf, GRID_WORD, inMonth, isGrid, LEAD_NOTE, leadFoot, LEVELS, levelLine, listOf, longDay, mathWord, money, monthWord, nameOf, noOf, outsOf, outWord, paidWord, PROGRAMS, realLine, SEES, SEES_LEAD, SEES_LEVEL, SEES_THEM, SEES_WHAT, selfOf, selfWord, slow, standOf, standWord, tile, totalOf, twiceOf, unsureOf, VIEWS, whenOf, whole, whoOf, whyOf } from '../lib/pay1243.js'
import { Asked, Kept } from './Kept1284'
import { Everyone, MonthNav, PayTop } from './PayTeam1286'
import { DealButton } from './SubmitDeal1282'
import { useDeals } from './useDeals1282'
import { thisMonth, usePay, usePayLook, usePayTeam } from './usePay1243'
import './pay1243.css'

// P1243 (Quincy's idea) — what each deal should pay and when. One number a day in four views; tap a day for its policies. Everything
// that isn't in the bank says "estimate". Eterna and the carriers pay the agent, Ohvara never does.
// P1284 — it fills itself from Eterna: every carrier in the comp grid has a number (one no payment has checked says so), and the comp level,
// the product and what was paid come in by themselves, each with its way out on the page. The owner opens the same page from his own menu.
// P1286 — and Team, next to Mine, for our Team Leaders and the owner: everybody for the month, then one agent's own page, read only, from the leader's copy.
const DOW = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']
const NONE = 'Your deals show up here when you submit one.'
const EMPTY = { sold: 'Deals you submit show up here, and so do the ones posted in WhatsApp.', theirs: 'Deals they submit show up here, and so do the ones posted in WhatsApp.', draft: 'No first drafts this month.', pay: 'Nothing is due this month.', paid: 'Nothing marked paid this month.' }
const STEPS = { 1: 'you brought them in', 2: 'one step further down' }
const okMonth = m => (/^\d{4}-(0[1-9]|1[0-2])$/.test(m || '') ? `${m}-01` : null)

// src: 'real' | 'sample' where the page isn't inside the agent's own portal (the owner's, in Admin). look: one page in a drawer, { id, load } and either why
// (an admin's look, written down) or lead (a leader's copy). onLost: they don't lead the team any more. next: what goes on top beside the month (only the
// new look has it, P1302).
export default function PayPage({ phone = false, look = null, src = null, onLost, next = null }) {
  const [params, setParams] = useSearchParams(), note = useNote(), root = useRef(null)
  const [at, setAt] = useState(() => ({ month: (!look && okMonth(params.get('month'))) || thisMonth(), view: VIEWS.some(v => v.key === params.get('view')) ? params.get('view') : 'pay' }))
  const mine = usePay(at.month, !look, src), says = mine.data ? !!mine.data.leads : null, [leads, setLeads] = useState(says)
  if (says !== null && says !== leads) setLeads(says)      // held while another month loads
  // whose page is open is in the address: Back goes back to the list, and a link can open somebody
  const who = look ? null : params.get('who'), team = usePayTeam(at.month, !!leads && !!who, src), [list, setList] = useState(null)
  if (team.data?.people && team.data !== list) setList(team.data)
  const open = (id, replace = false) => setParams(p => { const q = new URLSearchParams(p); if (id) q.set('who', id); else q.delete('who'); q.delete('open'); return q }, { replace })
  const lost = () => { open(null, true); note('You don’t lead the team right now, so this is your own pay'); mine.reload() }
  const no = !!team.data?.no, told = useRef(lost), agent = team.api.agent
  useEffect(() => { told.current = lost })
  useEffect(() => { if (no) told.current() }, [no])
  const one = useMemo(() => (who && who !== 'team' ? { id: who, lead: true, load: agent } : null), [who, agent])
  // a row opens at the top of the page; coming back, the list is where it was
  const was = useRef({ who, y: 0 })
  useLayoutEffect(() => {
    const box = root.current?.closest('[data-ma-scroll]') || document.scrollingElement, a = was.current; if (a.who === who || !root.current) return
    if (a.who === 'team') a.y = a.now ?? 0
    box.scrollTop = who === 'team' && a.who ? a.y : 0; a.who = who
    if (one && (!document.activeElement || document.activeElement === document.body)) root.current.querySelector('[data-pay-back]')?.focus({ preventScroll: true })
  }, [who, one])
  const pick = id => { was.current.now = (root.current?.closest('[data-ma-scroll]') || document.scrollingElement)?.scrollTop || 0; open(id) }
  if (look) return <Theirs look={look} phone={phone} at={at} onAt={setAt} onLost={onLost} />
  if (who && leads === null && mine.loading) return <LogoWait size="page" onRetry={mine.reload} />
  const own = <Page s={mine} phone={phone} at={at} onAt={setAt} next={next} />
  if (!leads) return own
  return (
    <div className={`tp-page fx-page p86${phone ? ' is-phone' : ''}`} ref={root}>
      <PayTop who={who} people={list?.people} onWho={pick} />
      {!who ? own : one ? <Theirs key={who} look={one} phone={phone} at={at} onAt={setAt} onLost={lost} /> : <Everyone s={team} held={list} month={at.month} onMonth={m => setAt(a => ({ ...a, month: m }))} onWho={pick} />}
    </div>
  )
}
function Theirs({ look, onLost, ...rest }) {
  const s = usePayLook(look, rest.at.month), gone = look.lead && s.code === '42501', tell = useRef(onLost)
  useEffect(() => { tell.current = onLost })
  useEffect(() => { if (gone) tell.current?.() }, [gone])
  return <Page s={s} look={look} {...rest} />
}
function Page({ s, look = null, phone, at, onAt, next = null }) {
  const [params, setParams] = useSearchParams(), { month, view } = at, [day, setDay] = useState(null), [howOn, setHow] = useState(false), [held, setHeld] = useState(null), how = howOn || (!look && params.get('open') === 'how')
  const cur = s.data?.month === month ? s.data : null, lost = !cur && !!s.error, lead = !!look?.lead
  if (cur && held !== cur) setHeld(cur)              // the frame stays while another month loads
  const d = cur || held
  const note = useNote(), [busy, setBusy] = useState(false), canSubmit = useDeals().on
  const { put, api, reload } = s, shown = useRef(null)
  useEffect(() => { shown.current = { month, reload } })
  if (day && cur && !daysOf(cur, view)[day]) setDay(null)   // nothing left on that day: closed for good, not until something lands there again
  const act = useCallback(async (f, said) => {
    setBusy(true)
    try {
      put(await f(month)); if (shown.current.month !== month) shown.current.reload()   // they moved on while it saved: that month may have changed too
      if (said) note(said); return true
    } catch (e) { note.bad(whyNot(e)); reload(); return false } finally { setBusy(false) }
  }, [put, reload, month, note])
  const closeHow = () => { setHow(false); if (params.get('open')) setParams(p => { const q = new URLSearchParams(p); q.delete('open'); return q }, { replace: true }) }
  if (!d && lead && s.hint === 'who') return <section className="fx-tile" data-pay-no><Empty title="You can’t open this one" sub="It’s a Team Leader’s, or they aren’t on the team any more." /></section>
  if (!d) return s.error ? <PageError onRetry={reload} sub={look && s.said ? s.error : null} /> : s.loading ? <LogoWait size="page" onRetry={reload} /> : <div className="tp-page fx-page"><Empty title="The Pay page isn’t on for you yet" sub="It opens one team at a time." /></div>
  const go = m => { onAt(a => ({ ...a, month: m })); setDay(null) }, setView = v => { onAt(a => ({ ...a, view: v })); setDay(null) }
  const howBtn = <button type="button" className="tp-btn ov-ghost p43-how" onClick={() => setHow(true)} data-pay-how><SlidersHorizontal size={15} aria-hidden="true" />How this works</button>
  const readOnly = !look ? false : lead && !d.account ? 'none' : true, list = lost ? null : d, cover = coverOf(list), tools = { d, api, act, busy, readOnly, lead }, asks = asksOf(list), outs = outsOf(list), unsure = unsureOf(list), itself = selfOf(list), twice = twiceOf(list)
  const first = cur?.any === false && !readOnly && !cur.owner && canSubmit      // nothing at all yet, and a button that changes it
  return (
    <Kept className={`tp-page fx-page p43${phone ? ' is-phone' : ''}${phone || look ? ' is-narrow' : ''}`} data-pay={view} data-month={month} data-pay-lead={lead || undefined} aria-busy={!cur || undefined}>
      <section className="fx-tile p43-top">
        <MonthNav month={month} today={d.today} onMonth={go}>{!phone && howBtn}</MonthNav>
        {lost ? <div className="p43-lost" role="alert"><p><b>We couldn’t load {monthWord(month)}.</b> Check your connection and try again.</p><button type="button" className="tp-primary fx-accent" onClick={reload}>Try again</button></div> : <Total d={d} month={month} on={!!cur} quiet={first} />}
        {first && <div className="p43-first" data-pay-first><p>{NONE}</p><DealButton done={reload} /></div>}
        {cover && <Cover c={cover} />}
        {!lost && (lead ? <Lead d={d} on={!!cur} /> : <From {...tools} onLevel={() => setHow(true)} />)}
        <p className="p43-foot"><Lock size={14} aria-hidden="true" /><span>{lead ? leadFoot(d) : readOnly ? 'They can see that you opened this.' : SEES[whoOf(d)]} Eterna and the carriers pay {readOnly ? 'them' : 'you'}, not Ohvara.</span></p>
        {phone && howBtn}
      </section>
      {!d.me.set && !readOnly && <Setup {...tools} />}
      {d.me.ask && !readOnly && <LevelAsk {...tools} />}
      <div className="p43-cols">
        <section className="fx-tile p43-cal" aria-label={`${VIEWS.find(v => v.key === view).label}, ${monthWord(month)}`}>
          <Seg label="What the calendar shows" className="p43-views" value={view} onChange={setView} options={VIEWS.map(v => ({ key: v.key, label: (phone && v.short) || v.label }))} />
          <Month d={cur} lost={lost} monthly={d.me.how === 'monthly'} today={d.today} month={month} view={view} day={day} onDay={setDay} narrow={phone || !!look} quiet={first} them={readOnly} />
        </section>
        <aside className="p43-side">
          {next?.(d)}
          {asks.length > 0 && !readOnly && <Asks asks={asks} tools={tools} />}
          {asks.length > 0 && lead && <Fold title={`Still open (${asks.length})`} open name="open">{asks.map(({ i }) => <Deal key={i.key} i={i} {...tools} />)}</Fold>}
          {unsure.length > 0 && <Fold title={`No number on ${deals(unsure.length)}`} open={asks.length === 0} name="unsure">{unsure.map(i => <Deal key={i.key} i={i} {...tools} />)}</Fold>}
          {itself.length > 0 && <Fold title={`${listOf([...new Set(itself.map(i => i.carrier))])} ${new Set(itself.map(i => i.carrier)).size === 1 ? 'pays' : 'pay'} ${readOnly ? 'them' : 'you'} directly (${itself.length})`} name="self">{itself.map(i => <Deal key={i.key} i={i} {...tools} />)}</Fold>}
          {outs.length > 0 && <Fold title={`Dropped out (${outs.length})`} open name="out">{outs.map(i => <Deal key={i.key} i={i} {...tools} />)}</Fold>}
          {twice.length > 0 && !readOnly && <Fold title={`Left out, counted twice (${twice.length})`} name="twice">{twice.map(i => <div key={i.key} className="p43-deal"><div className="p43-row"><p><b>{nameOf(i)}</b><small>{factsOf(i)}</small></p></div><button type="button" className="p43-change" disabled={busy} onClick={() => act(m => api.mark(i.key, { state: 'fine' }, m), 'Back on your list')}>Put it back</button></div>)}</Fold>}
        </aside>
      </div>
      <Day day={day} view={view} d={cur} onClose={() => setDay(null)} tools={tools} />
      <How open={how} onClose={closeHow} {...tools} phone={phone} />
    </Kept>
  )
}

// Said once, instead of the same line on every deal.
function Cover({ c }) {
  return <p className="p43-cover" data-pay-cover={c.have.length}><b>The numbers come from Eterna’s comp grid.</b> {c.have.length ? `${listOf(c.have)} ${c.have.length === 1 ? 'is' : 'are'} checked against real payments. Other numbers say “not checked yet”.` : 'They say “not checked yet” until real payments match.'}</p>
}
// What came in from Eterna by itself, each with its way out.
function From({ d, api, act, busy, readOnly, onLevel }) {
  const [off, setOff] = useState(false), me = d.me, real = d.real || {}, now = me.set && me.now, on = real.open && real.yes
  if (readOnly || (!now && !on)) return null
  return (
    <div className="p43-from" data-pay-from>
      {now && <p data-pay-level-line={now.by || 'me'}><span>Comp level {now.level}, {now.by === 'eterna' ? 'from Eterna' : 'picked by you'}.</span> <button type="button" className="p43-change" onClick={onLevel}>Change</button></p>}
      {on && <p data-pay-real-line={real.here ? 'here' : 'soon'}><span>{real.here ? 'Your payments come from Eterna.' : real.team ? 'What Eterna paid you is in, and your Team Leaders see it. It shows here once we’re sure which one is you.' : 'Your payments will come from Eterna.'}</span> {!off && <button type="button" className="p43-change" onClick={() => setOff(true)} data-pay-real-off data-next>Turn off</button>}</p>}
      {on && off && <RealOff api={api} act={act} busy={busy} back="Turn it back on in How this works." onDone={() => setOff(false)} />}
      {real.here && real.balance != null && <dl className="p43-real">{[['Balance', real.balance], ['Reserve', real.reserve], ['You owe carriers', real.debt || null]].filter(([, n]) => n != null).map(([k, n]) => <div key={k}><dt>{k}</dt><dd className={`tp-money${n < 0 ? ' is-back' : ''}`}>{money(n)}</dd></div>)}</dl>}
    </div>
  )
}
// P1286: a leader's copy. What's left out is said on every page, never only when it's so: that would tell them somebody owes.
function Lead({ d, on }) {
  return <div className="p86-lines" data-pay-lead-lines={on || undefined}><p data-pay-level-line={d.me.now?.by || (d.me.set ? 'me' : 'none')}>{levelLine(d.me.now, true)}</p>{d.real.open && <p data-pay-real-line={d.real.here ? 'here' : 'soon'}>{realLine(d)}</p>}<p data-pay-lead-note>{LEAD_NOTE}</p></div>
}
// Turning them off erases them, so it's asked first, from both places it can be tapped.
function RealOff({ api, act, busy, back, onDone }) {
  return <Asked className="p43-sure" label="Turn off your payments from Eterna"><p>This erases your payments, balance and reserve from Ohvara. Eterna still has them. {back}</p><div className="p43-acts"><button type="button" className="tp-primary fx-accent" disabled={busy} onClick={() => act(m => api.real(false, m), 'Off, and erased').then(onDone)} data-pay-real-off-yes>Turn it off</button><button type="button" className="tp-btn ov-ghost" disabled={busy} onClick={onDone} data-pay-real-keep>Keep it on</button></div></Asked>
}
// Eterna shows another level than the one they picked. Asked once for each new one.
function LevelAsk({ d, api, act, busy }) {
  const { now, eterna } = d.me
  return <section className="fx-tile p43-box p43-setup" aria-labelledby="p43-lvl" data-pay-level-ask={eterna.level}><h3 id="p43-lvl">Eterna shows a different comp level now. Use it?</h3><p>You picked {now?.level}. Eterna shows {eterna.level}. If you use it, it follows Eterna from now on, and older deals keep the one they had.</p>
    <div className="p43-acts"><button type="button" className="tp-primary fx-accent" disabled={busy} onClick={() => act(m => api.set({ follow: true }, m), `Using ${eterna.level}`)} data-pay-follow="yes">Use Eterna’s</button><button type="button" className="tp-btn ov-ghost" disabled={busy} onClick={() => act(m => api.set({ follow: false }, m), `Keeping ${now?.level}`)} data-pay-follow="no">Keep mine</button></div></section>
}

function Total({ d, month, on, quiet }) {
  const { paid, expected, unchecked = 0, late, unsure } = d.sums, all = paid + expected, share = all > 0 ? Math.max(0, Math.min(100, (paid / all) * 100)) : 0, none = paid === 0 && expected === 0 && !(d.paid || []).some(p => inMonth(p.on, month))   // paid and taken back isn't nothing
  const more = [late > 0 && `${deals(late)} should be in by now, not counted here`, unsure > 0 && `${unsure} we can’t put a number on yet`].filter(Boolean).join(' · ')
  // another month's numbers are never shown under this month's name, so they're blank until it's here
  return (
    <div className={`p43-total${on ? '' : ' is-wait'}`} data-pay-total={all.toFixed(2)} aria-hidden={!on || undefined}>
      <p className="p43-sum"><b className="tp-money p43-big">{money(all)}</b><small>{expected > 0 ? paid !== 0 ? 'Paid plus expected, an estimate' : 'Expected, an estimate' : `Paid in ${monthWord(month).split(' ')[0]}`}</small></p>
      {all > 0 && <div className="p43-bar" aria-hidden="true"><i className="is-paid" style={{ width: `${share}%` }} /><i className="is-exp" style={{ width: `${100 - share}%` }} /></div>}
      <dl>
        <div><dt><i className="p43-dot is-paid" aria-hidden="true" />Paid</dt><dd className="tp-money" data-pay-paid>{money(paid)}</dd></div>
        <div><dt><i className="p43-dot is-exp" aria-hidden="true" />Expected <em>estimate</em></dt><dd className="tp-money" data-pay-expected>{money(expected)}</dd></div>
      </dl>
      {unchecked > 0 && <p className="p43-more is-first" data-pay-unchecked={unchecked}><b className="tp-money">{whole(unchecked)}</b> of this isn’t checked yet.</p>}
      {more ? <p className="p43-more">{more}</p> : none && !quiet && <p className="p43-more">Nothing paid or due in {monthWord(month).split(' ')[0]} so far.</p>}
    </div>
  )
}

function Month({ d, lost, monthly, today, month, view, day, onDay, narrow, quiet, them }) {
  const cells = useMemo(() => trimGrid(monthGrid(Number(month.slice(0, 4)), Number(month.slice(5, 7)))), [month]), days = useMemo(() => daysOf(d, view), [d, view]), t = totalOf(d, view, month)
  const word = { sold: 'AP submitted', draft: 'AP drafting', pay: 'estimated', paid: 'paid' }[view]
  return <>
    <div className="p43-dow" aria-hidden="true">{DOW.map(x => <span key={x}>{x}</span>)}</div>
    <div className={`p43-grid is-${view}`}>
      {cells.map(c => {
        const x = c.inMonth ? days[c.iso] : null, late = x && view === 'pay' && x.rows.some(i => i.how === 'late')
        const cls = `p43-day${c.inMonth ? '' : ' is-away'}${c.iso === today ? ' is-today' : ''}${x ? ' has' : ''}${x?.soft ? ' is-soft' : ''}${x?.grid && !x.soft ? ' is-grid' : ''}${late ? ' is-late' : ''}${x && x.n < 0 ? ' is-back' : ''}${day === c.iso ? ' is-on' : ''}`
        if (!x) return <div key={c.iso} className={cls}><span>{c.n}</span></div>
        return <button key={c.iso} type="button" className={cls} data-day={c.iso} aria-label={`${longDay(c.iso)}: ${x.soft ? `${deals(x.rows.length)}, no number yet` : `${money(x.n)} ${word}${x.grid ? ', not checked yet' : ''}, ${deals(x.rows.length)}`}`} aria-haspopup="dialog" onClick={() => onDay(c.iso)}><span>{c.n}</span><b className="tp-money">{x.soft ? '?' : tile(x.n, narrow)}</b></button>
      })}
    </div>
    {!quiet && <p className="p43-key">{!d ? lost ? 'That month didn’t load.' : 'Loading that month' : t.count ? view === 'pay' ? 'Every number here is an estimate. Tap a day to see its policies.' : <><b className="tp-money">{view === 'paid' ? money(t.n) : whole(t.n)}</b> {word} in {monthWord(month).split(' ')[0]}, {view === 'paid' ? deals(t.count, 'payment', 'payments') : deals(t.count)}. Tap a day to see them.</> : view === 'pay' && monthly ? `${them ? 'They’re' : 'You’re'} paid month by month. We only work out each policy’s first month for now.` : d.any === false && d.owner ? 'Your deals show up here when Eterna shows them.' : EMPTY[them && view === 'sold' ? 'theirs' : view]}</p>}
  </>
}

function Day({ day, view, d, onClose, tools }) {
  const x = day && d ? daysOf(d, view)[day] : null, v = VIEWS.find(y => y.key === view)
  return (
    <Drawer open={!!x} onClose={onClose} title={day ? longDay(day) : ''} sub={x ? `${v.label}: ${x.soft ? 'no number yet' : view === 'pay' ? `${money(x.n)}, an estimate` : view === 'paid' ? money(x.n) : `${whole(x.n)} AP`}` : ''}>
      <Kept className="p43-list" data-pay-day={day}>{(x?.rows || []).map(i => (view === 'paid' ? <PaidRow key={i.id} p={i} {...tools} /> : <Deal key={i.key} i={i} view={view} {...tools} />))}</Kept>
    </Drawer>
  )
}
function PaidRow({ p, d, api, act, busy, readOnly }) {
  return <div className="p43-deal" data-pay-event={p.id}><div className="p43-row"><p><b>{nameOf(p, readOnly)}</b><small>{factsOf(p)}</small></p><b className={`tp-money p43-n${p.amt < 0 ? ' is-back' : ' is-paid'}`}>{money(p.amt)}</b></div><p className="p43-why">{paidWord(p, d.today, readOnly)}</p>
    {p.by === 'me' && !readOnly && <button type="button" className="p43-change" disabled={busy} onClick={() => act(m => api.mark(p.key, { unpaid: true }, m), 'Taken back')}>It didn’t pay</button>}</div>
}

// One deal: what it should pay, why, when. What it needs from them is right there; anything else is behind Change something.
function Deal({ i, d, api, act, busy, readOnly, view = 'pay' }) {
  const [more, setMore] = useState(false), [tool, setTool] = useState(null), no = noOf(i, readOnly), grid = isGrid(i), itself = i.how === 'self', out = i.how === 'out', done = i.how === 'paid', share = i.kind === 'override', when = !out && !done && whenOf(i, d, readOnly)
  const mark = (p, said) => act(m => api.mark(i.key, p, m), said).then(ok => { if (ok) { setTool(null); setMore(false) } }), flip = t => setTool(x => (x === t ? null : t))
  const n = view === 'sold' || view === 'draft' ? <b className="tp-money p43-n">{i.ap ? whole(i.ap) : '—'}<em>AP</em></b> : i.how === 'paid' ? <Chip tone="green">Paid</Chip> : out ? <b className="tp-money p43-n is-gone">{i.est ? money(i.est.net) : ''}</b> : i.est ? <b className={`tp-money p43-n${grid ? ' is-grid' : ''}`}>{i.est.top && <i>Up to</i>}{money(i.amt ?? i.est.net)}<em>estimate</em></b> : null
  const can = !readOnly && !done, late = slow(i, d), askProduct = i.no === 'product', askDraft = !i.draft && !!i.est, owes = d.me.owe > 0 || i.owed > 0 || d.real?.balance < 0
  return (
    <div className={`p43-deal${out ? ' is-out' : ''}`} data-pay-deal={i.key} data-how={i.how}>
      <div className="p43-row"><p><b>{nameOf(i, readOnly)}</b><small>{factsOf(i)}</small></p>{n}</div>
      {out ? <p className="p43-why"><strong>{outWord(i, d.today)}.</strong>{i.eterna && i.word ? ` Eterna says “${i.word}”.` : ''} {i.est ? 'Not counted any more.' : ''}</p>
        : itself && i.self ? <p className="p43-why" data-pay-self>{selfWord(i, readOnly)}</p> : no ? <p className="p43-why"><strong>{no[0]}{no[0].endsWith('?') ? '' : '.'}</strong> {no[1]}</p> : done && !i.est ? <p className="p43-why">This one paid.</p> : <p className="p43-why" data-pay-math>{whyOf(i)}.{i.owed ? ` ${money(i.owed)} goes to what ${readOnly ? 'they' : 'you'} owe Eterna first.` : ''}{!grid && i.est?.checked === false ? ' We haven’t checked this product against a real payment.' : ''}{i.state === 'risk' ? ' They missed a payment.' : ''}</p>}
      {grid && !out && !done && <p className="p43-gridword" data-pay-grid><CircleDashed size={14} aria-hidden="true" />{GRID_WORD}</p>}
      {when && (!no || !i.draft) && <p className="p43-when">{when}{i.eterna && i.word && i.how !== 'paid' ? ` Eterna says “${i.word}”.` : ''}</p>}
      {/* a leader's own share of a teammate's deal: only whether it came in */}
      {can && !out && share && i.est && <div className="p43-acts"><button type="button" className={late ? 'tp-primary fx-accent' : 'tp-btn ov-ghost'} disabled={busy} aria-expanded={tool === 'paid'} onClick={() => flip('paid')}>It paid</button></div>}
      {can && !out && !share && <>
        {late && <div className="p43-acts"><button type="button" className="tp-primary fx-accent" disabled={busy} aria-expanded={tool === 'paid'} onClick={() => { setMore(false); flip('paid') }}>It paid</button><button type="button" className="tp-btn ov-ghost" aria-expanded={tool === 'fell'} onClick={() => { setMore(false); flip('fell') }}>It fell through</button></div>}
        {askProduct && <PickProduct i={i} api={api} busy={busy} only={i.choices} onPick={p => mark({ product: p }, 'Got it')} />}
        {askDraft && <DayForm label="First draft day" busy={busy} onSave={v => mark({ draft: v }, 'Got it')} />}
        <button type="button" className="p43-change" aria-expanded={more} onClick={() => { setMore(m => !m); setTool(null) }}>{more ? 'Never mind' : 'Change something'}</button>
        {more && <div className="p43-acts">
          {!late && <button type="button" className="tp-btn ov-ghost" aria-expanded={tool === 'paid'} onClick={() => flip('paid')}>It paid</button>}
          {i.product && !['carrier', 'less', 'more'].includes(i.no) && <button type="button" className="tp-btn ov-ghost" aria-expanded={tool === 'product'} onClick={() => flip('product')}>Wrong product</button>}
          {!askDraft && <button type="button" className="tp-btn ov-ghost" aria-expanded={tool === 'draft'} onClick={() => flip('draft')}>{i.draft ? 'New draft day' : 'Add the draft day'}</button>}
          {!late && <button type="button" className="tp-btn ov-ghost" aria-expanded={tool === 'fell'} onClick={() => flip('fell')}>It fell through</button>}
          <button type="button" className="tp-btn ov-ghost" disabled={busy} onClick={() => mark({ state: 'twice' }, 'Left out')} data-pay-twice>Counted twice</button>
        </div>}
        {tool === 'product' && <PickProduct i={i} api={api} busy={busy} onPick={p => mark({ product: p }, 'Got it')} />}
        {tool === 'draft' && <DayForm label="First draft day" value={i.draft} busy={busy} onSave={v => mark({ draft: v }, 'Got it')} />}
        {tool === 'fell' && <div className="p43-acts" role="group" aria-label="What happened">{[['declined', 'Declined'], ['canceled', 'Canceled'], ['lapsed', 'Lapsed']].map(([k, w]) => <button key={k} type="button" className="tp-btn ov-ghost" disabled={busy} data-fell={k} onClick={() => mark({ state: k }, 'Taken off what’s expected')}>{w}</button>)}</div>}
      </>}
      {can && !out && tool === 'paid' && <PaidForm i={i} zero={owes} today={d.today} busy={busy} onSave={(paid, on) => mark({ paid, on }, 'Marked paid')} />}
      {can && out && !share && <button type="button" className="p43-change" disabled={busy} onClick={() => mark({ state: 'fine' }, 'Back on. It counts again')}>It’s back on</button>}
    </div>
  )
}
// only = Eterna's name fits just these, so only they're asked about. The whole list is one tap away.
function PickProduct({ i, api, busy, only, onPick }) {
  const [list, setList] = useState(null), [bad, setBad] = useState(false), [all, setAll] = useState(!only?.length), [turn, setTurn] = useState(0), few = !!only?.length && (!all || bad)   // the short list stays when the long one didn't load
  useEffect(() => { if (!all) return undefined; let on = true; api.products(i.carrier).then(l => { if (on) setList(l || []) }, () => on && setBad(true)); return () => { on = false } }, [api, i.carrier, all, turn])
  return <>
    {few && <div className="p43-pick" role="group" aria-label={`Which ${i.carrier} product`} data-pay-only={only.length}>{only.map(p => <button key={p} type="button" className="tp-btn ov-ghost" disabled={busy} onClick={() => onPick(p)}>{p}</button>)}{!all && <button type="button" className="p43-change" onClick={() => setAll(true)}>It’s another one</button>}</div>}
    {all && (bad ? <p className="p43-why" role="alert">The whole list didn’t load. <button type="button" className="p43-change" onClick={() => { setBad(false); setTurn(n => n + 1) }} data-pay-again data-next>Try again</button></p>
      : <div className="p43-form" tabIndex={-1} data-next><Select label={`${i.carrier} product`} value={i.product || ''} disabled={!list || busy} placeholder={list ? 'Pick the product' : 'One moment'} onChange={onPick} options={(list || []).map(p => ({ value: p, label: p }))} /></div>)}
  </>
}
function DayForm({ label, value, busy, onSave }) {
  const [v, setV] = useState(value || '')
  return <form className="p43-form" onSubmit={e => { e.preventDefault(); if (v) onSave(v) }}><Field label={label}><input className="tp-input" type="date" value={v} onChange={e => setV(e.target.value)} aria-label={label} data-pay-draft /></Field><button type="submit" className="tp-primary fx-accent" disabled={busy || !v}>Save</button></form>
}
function PaidForm({ i, zero, today, busy, onSave }) {
  const [n, setN] = useState(String(i.amt ?? i.est?.net ?? '')), [on, setOn] = useState(i.pay && i.pay < today ? i.pay : today), v = Number(n.replace(/[$,\s]/g, '')), good = v > 0 || (zero && v === 0 && n.trim() !== '')
  return <form className="p43-form" onSubmit={e => { e.preventDefault(); if (good) onSave(v, on) }} data-pay-form="paid"><Field label="How much landed" hint={zero ? 'Put 0 if it all went to what you owe.' : undefined}><input className="tp-input tm-mono" inputMode="decimal" value={n} onChange={e => setN(e.target.value)} aria-label="How much landed" data-pay-amt /></Field>
    <Field label="Which day"><input className="tp-input" type="date" max={today} value={on} onChange={e => setOn(e.target.value)} aria-label="Which day" /></Field><button type="submit" className="tp-primary fx-accent" disabled={busy || !good || !on}>Save</button></form>
}

function Asks({ asks, tools }) {
  const [all, setAll] = useState(false), shown = all ? asks : asks.slice(0, 3)
  return (
    <section className="fx-tile p43-box" aria-labelledby="p43-asks" data-pay-asks={asks.length}><h3 id="p43-asks">Needs you ({asks.length})</h3>
      <div className="p43-list">{shown.map(({ i }) => <Deal key={i.key} i={i} {...tools} />)}</div>
      {asks.length > shown.length && <button type="button" className="p43-fold" onClick={() => setAll(true)}>Show all {asks.length}</button>}
    </section>
  )
}
function Fold({ title, open: first = false, name, children }) {
  const [open, setOpen] = useState(first)
  return <section className="fx-tile p43-box" data-pay-fold={name}><button type="button" className="p43-fold is-head" aria-expanded={open} onClick={() => setOpen(o => !o)}>{title}<ChevronDown size={16} aria-hidden="true" /></button>{open && <div className="p43-list">{children}</div>}</section>
}

// ── Their level, and how the numbers are made ───────────────────────────────────────────────────────────────────────────────────
function Setup({ d, api, act, busy }) {
  return <section className="fx-tile p43-box p43-setup" aria-labelledby="p43-setup" data-pay-setup><h3 id="p43-setup">What’s your comp level?</h3><p>It’s on your Eterna home page, next to Comp. {SEES_LEVEL[whoOf(d)]}</p>
    <LevelForm busy={busy} onSave={v => act(m => api.set(v, m), 'Saved. Your estimates are in')} /></section>
}
function LevelForm({ now, today, busy, onSave }) {
  const [level, setLevel] = useState(now ? String(now.level) : ''), [program, setProgram] = useState(now?.program || ''), [from, setFrom] = useState(today || '')
  const same = now && String(now.level) === level && now.program === program
  return <div className="p43-form is-level"><Field label="Comp level"><Select label="Comp level" value={level} search={false} placeholder="Pick one" onChange={setLevel} options={LEVELS.map(l => ({ value: String(l), label: String(l) }))} /></Field>
    <Field label="Program"><Select label="Program" value={program} search={false} placeholder="Pick one" onChange={setProgram} options={PROGRAMS.map(p => ({ value: p, label: p }))} /></Field>
    {now && !same && <Field label="Starting" hint="Older deals keep the level they were sold at."><input className="tp-input" type="date" value={from} onChange={e => setFrom(e.target.value)} aria-label="Starting" /></Field>}
    {!same && <button type="button" className="tp-primary fx-accent" disabled={busy || !level || !program || (now && !from)} onClick={() => onSave({ level: Number(level), program, ...(now ? { from } : {}) })} data-pay-level>Save</button>}
    {now && now.by !== 'eterna' && !same && level && program && <button type="button" className="p43-change" disabled={busy} onClick={() => onSave({ level: Number(level), program, from: now.from })} data-pay-wrong>I picked the wrong one before</button>}</div>
}
function How({ open, onClose, d, api, act, busy, readOnly, lead, phone }) {
  const [owe, setOwe] = useState(null), [sure, setSure] = useState(false), [off, setOff] = useState(false), me = d.me, real = d.real || {}, oweN = Number(String(owe ?? '').replace(/[$,\s]/g, ''))
  const set = (p, said) => act(m => api.set(p, m), said), over = me.over || {}, gens = d.gens || []
  const step = (id, g) => { const o = { ...over }; delete o[id]; set({ over: g ? { ...o, [id]: Number(g) } : o }, 'Saved') }
  const close = () => { setSure(false); setOff(false); setOwe(null); onClose() }
  return (
    <Drawer open={open} onClose={close} title="How this works" sub={`${readOnly ? 'Their' : 'Your'} numbers, and how close they come`}>
      <Kept className="p43-howto" data-pay-howto>
        {!readOnly && me.set && <section data-pay-level-how={me.now?.by || 'me'}><h3>Your level</h3>{me.now?.by === 'eterna' ? <p>It comes from Eterna and changes by itself. Pick another one and yours stays.</p> : me.eterna && me.eterna.level !== me.now?.level ? <p>You picked this one. Eterna shows {me.eterna.level}. <button type="button" className="p43-change" disabled={busy} onClick={() => set({ follow: true }, `Using ${me.eterna.level}`)}>Use Eterna’s</button></p> : null}
          <LevelForm key={JSON.stringify(me.now)} now={me.now} today={d.today} busy={busy} onSave={v => set(v, 'Saved')} />
          {me.levels.length > 1 && <ul className="p43-plain">{[...me.levels].reverse().map(l => <li key={l.from}>{l.level} on {l.program}{l.from > '2001' ? `, from ${dayWord(l.from, d.today)}` : ', before that'}</li>)}</ul>}
          <Rule title="Eterna pays me month by month" sub="Turn this on if you’re paid as earned, not months up front."><Switch label="Eterna pays me month by month" on={me.how === 'monthly'} onChange={v => !busy && set({ how: v ? 'monthly' : 'advance' }, 'Saved')} /></Rule>
          {!(real.yes && real.balance != null) && <form className="p43-form" onSubmit={e => { e.preventDefault(); if (owe !== null && oweN >= 0) set({ owe: oweN }, 'Saved').then(ok => ok && setOwe(null)) }}><Field label="What you owe Eterna right now" hint="A balance below zero is paid off before anything lands."><input className="tp-input tm-mono" inputMode="decimal" value={owe ?? String(me.owe || 0)} onChange={e => setOwe(e.target.value)} aria-label="What you owe Eterna right now" data-pay-owe /></Field>{owe !== null && oweN !== Number(me.owe || 0) && <button type="submit" className="tp-primary fx-accent" disabled={busy || !(oweN >= 0)}>Save</button>}</form>}</section>}
        <section><h3>The math</h3><p>{mathWord(d, readOnly)} It should land the next working day after Eterna’s slip{d.timing?.days != null ? `, which comes about ${deals(d.timing.days, 'working day', 'working days')} after the first draft` : ''}.{d.timing?.sure ? '' : ' That timing is our best guess for now.'}</p></section>
        {!readOnly && d.leader && d.people && <section data-pay-over><h3>Your overrides</h3>
          {gens.length ? <p>Whose deals pay you, and how did they come in? Only your share shows here.</p> : <p>On {me.now?.program && me.now.program !== 'Not sure' ? me.now.program : 'most programs'}, an override is the gap between two comp levels. We don’t work those out.{real.here ? ' The ones Eterna paid you are in Paid.' : ''}</p>}
          {gens.length > 0 && (d.people.length ? <div className="p43-people">{d.people.map(p => <div key={p.id} className="p43-person"><span>{p.name}</span><Select label={`How ${p.name} came in`} value={String(over[p.id] || '')} search={false} disabled={busy} placeholder="No override" onChange={g => step(p.id, g)} options={[{ value: '', label: 'No override' }, ...gens.map(g => ({ value: String(g.gen), label: `${g.pct}%, ${STEPS[g.gen] || `${g.gen} steps down`}` }))]} /></div>)}</div> : <p>Nobody on your team has posted a deal yet.</p>)}</section>}
        <section><h3>How close we come</h3><p>Every number starts from Eterna’s comp grid. We run the same math on real Eterna payments, with no names. Once 3 from a carrier come within 95%, it’s checked. If they come out more than 10% off, we don’t show a number.</p>
          <ul className="p43-fit">{d.fit.map(f => { const k = standOf(f), Icon = { checked: Check, grid: CircleDashed, self: Landmark }[k] || CircleX; return <li key={f.carrier} data-fit={k}><Icon size={16} aria-hidden="true" /><span><b>{f.carrier}</b><small>{standWord(f, readOnly)}.</small></span></li> })}</ul></section>
        {real.open && !readOnly && <section data-pay-real={real.yes ? 'yes' : 'no'}><h3>Your payments from Eterna</h3>
          <Rule title="Bring in my payments" sub={`Once a day we read your payments, balance and reserve in Eterna and show them here.${whoOf(d) === 'member' ? ' Your Team Leaders don’t see your balance or reserve.' : ''} Turn this off and they’re erased.`}><Switch label="Bring in my payments" on={!!real.yes} onChange={v => !busy && (v ? act(m => api.real(true, m), 'On. They come with the next read') : setOff(true))} /></Rule>
          {off && real.yes && <RealOff api={api} act={act} busy={busy} back="You can turn it back on here." onDone={() => setOff(false)} />}
          {real.yes && <p>{real.here && real.at ? `Last read ${new Date(real.at).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}.` : real.team ? 'They’re in, and your Team Leaders see them. They show here once we’re sure which one is you.' : 'Nothing has come in yet.'}</p>}</section>}
        {lead ? <section data-pay-looks="lead"><h3>Who can see this</h3><p>{SEES_LEAD(d)}</p></section> : <section data-pay-looks={d.looks.length}><h3>Who can see this</h3><p>{(readOnly ? SEES_THEM : SEES_WHAT)[whoOf(d)]} It’s never in Activity.{d.owner ? '' : ` If somebody at Ohvara opens ${readOnly ? 'their' : 'your'} whole page to help ${readOnly ? 'them' : 'you'}, they have to say why, and it’s listed here.`}</p>
          {d.owner ? null : d.looks.length ? <ul className="p43-plain">{d.looks.map(l => <li key={l.at}><b>{l.by || 'Ohvara'}</b>, {new Date(l.at).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}: {l.why}</li>)}</ul> : <p className="p43-none">Nobody at Ohvara has opened it.</p>}</section>}
        {!readOnly && me.set && <section><h3>Start over</h3>{sure ? <Asked label="Erase my pay info"><p>This erases your level and what you said about your deals{real.open && real.yes ? ', and your payments from Eterna, which stay off until you turn them on' : ''}. Your deals stay.{whoOf(d) === 'member' ? ' Your Team Leaders still see the comp level and products Eterna has.' : ''}</p><div className="p43-acts"><button type="button" className="tp-btn ov-ghost tp-danger" disabled={busy} onClick={() => act(m => api.erase(m), 'Erased').then(ok => ok && close())} data-pay-erase>Yes, erase it</button><button type="button" className="tp-btn ov-ghost" disabled={busy} onClick={() => setSure(false)}>Keep it</button></div></Asked> : <button type="button" className="p43-change" onClick={() => setSure(true)} data-next>Erase my pay info</button>}</section>}
        {phone && <span className="p43-end" aria-hidden="true" />}
      </Kept>
    </Drawer>
  )
}
const Rule = ({ title, sub, children }) => <div className="p43-rule"><span><b>{title}</b><small>{sub}</small></span>{children}</div>
