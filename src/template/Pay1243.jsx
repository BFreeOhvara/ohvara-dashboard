import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { Check, ChevronDown, ChevronLeft, ChevronRight, CircleX, Lock, SlidersHorizontal } from 'lucide-react'
import { Chip, Drawer, Empty, Field, Seg, Switch, useNote } from './kit'
import { Select } from './Select'
import { LogoWait } from '../components/shared/Loader'
import { PageError } from '../components/shared/PageError'
import { monthGrid, trimGrid } from './m/appModel'
import { asksOf, coverOf, dayWord, daysOf, deals, factsOf, farMonth, firstOf, fitWord, LEVELS, listOf, longDay, money, monthWord, nameOf, noOf, outsOf, outWord, paidWord, PROGRAMS, shiftMonth, slow, tile, totalOf, twiceOf, unsureOf, VIEWS, whenOf, whole, whyOf } from '../lib/pay1243.js'
import { thisMonth, usePay, usePayLook } from './usePay1243'
import './pay1243.css'

// P1243 (Quincy's idea) — what each deal should pay and when. One number a day in four views; tap a day for its policies. Everything
// that isn't in the bank says "estimate". Eterna and the carriers pay the agent, Ohvara never does, and nobody else can open this page.
const DOW = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']
const EMPTY = { sold: 'Deals you submit show up here, and so do the ones posted in WhatsApp.', draft: 'No first drafts this month.', pay: 'Nothing is due this month.', paid: 'Nothing marked paid this month.' }
const STEPS = { 1: 'you brought them in', 2: 'one step further down' }
const okMonth = m => (/^\d{4}-(0[1-9]|1[0-2])$/.test(m || '') ? `${m}-01` : null)

export default function PayPage({ phone = false, look = null }) {
  const [params, setParams] = useSearchParams()
  const [month, setMonth] = useState(() => (look ? thisMonth() : okMonth(params.get('month')) || thisMonth())), [view, setView] = useState(() => (VIEWS.some(v => v.key === params.get('view')) ? params.get('view') : 'pay'))
  const [day, setDay] = useState(null), [howOn, setHow] = useState(false), [held, setHeld] = useState(null), how = howOn || (!look && params.get('open') === 'how')
  const mine = usePay(month, !look), theirs = usePayLook(look, month), s = look ? theirs : mine
  const cur = s.data?.month === month ? s.data : null, lost = !cur && !!s.error
  if (cur && held !== cur) setHeld(cur)              // the frame stays while another month loads
  const d = cur || held
  const note = useNote(), [busy, setBusy] = useState(false)
  const { put, api, reload } = s, shown = useRef(null)
  useEffect(() => { shown.current = { month, reload } })
  if (day && cur && !daysOf(cur, view)[day]) setDay(null)   // nothing left on that day: closed for good, not until something lands there again
  const act = useCallback(async (f, said) => {
    setBusy(true)
    try {
      put(await f(month)); if (shown.current.month !== month) shown.current.reload()   // they moved on while it saved: that month may have changed too
      if (said) note(said); return true
    } catch (e) { note.bad(e.message); reload(); return false } finally { setBusy(false) }
  }, [put, reload, month, note])
  const closeHow = () => { setHow(false); if (params.get('open')) setParams(p => { const q = new URLSearchParams(p); q.delete('open'); return q }, { replace: true }) }
  if (!d) return s.error ? <PageError onRetry={reload} sub={look && s.said ? s.error : null} /> : s.loading ? <LogoWait size="page" onRetry={reload} /> : <div className="tp-page fx-page"><Empty title="The Pay page isn’t on for you yet" sub="It opens one team at a time." /></div>
  const go = by => { setMonth(m => shiftMonth(m, by)); setDay(null) }
  const howBtn = <button type="button" className="tp-btn ov-ghost p43-how" onClick={() => setHow(true)} data-pay-how><SlidersHorizontal size={15} aria-hidden="true" />How this works</button>
  const readOnly = !!look, list = lost ? null : d, cover = coverOf(list), tools = { d, api, act, busy, readOnly, cover }, asks = asksOf(list), outs = outsOf(list), unsure = unsureOf(list), twice = twiceOf(list), other = month !== firstOf(d.today), far = farMonth(month, d.today)
  return (
    <div className={`tp-page fx-page p43${phone ? ' is-phone' : ''}${phone || look ? ' is-narrow' : ''}`} data-pay={view} data-month={month} aria-busy={!cur || undefined}>
      <section className="fx-tile p43-top">
        <div className="p43-nav">
          <button type="button" className="p43-arrow" aria-label="Month before" disabled={far.first} onClick={() => go(-1)}><ChevronLeft size={20} aria-hidden="true" /></button>
          <h2 aria-live="polite">{monthWord(month)}</h2>
          <button type="button" className="p43-arrow" aria-label="Month after" disabled={far.last} onClick={() => go(1)}><ChevronRight size={20} aria-hidden="true" /></button>
          {other && <button type="button" className="tp-btn ov-ghost p43-now" onClick={() => { setMonth(firstOf(d.today)); setDay(null) }}>This month</button>}
          {!phone && howBtn}
        </div>
        {lost ? <div className="p43-lost" role="alert"><p><b>We couldn’t load {monthWord(month)}.</b> Check your connection and try again.</p><button type="button" className="tp-primary fx-accent" onClick={reload}>Try again</button></div> : <Total d={d} month={month} on={!!cur} />}
        {cover && <Cover c={cover} />}
        <p className="p43-foot"><Lock size={14} aria-hidden="true" />{readOnly ? 'They can see that you opened this.' : 'Nobody on your team can see this page.'} Eterna and the carriers pay {readOnly ? 'them' : 'you'}, not Ohvara.</p>
        {phone && howBtn}
      </section>
      {!d.me.set && !readOnly && <Setup {...tools} />}
      <div className="p43-cols">
        <section className="fx-tile p43-cal" aria-label={`${VIEWS.find(v => v.key === view).label}, ${monthWord(month)}`}>
          <Seg label="What the calendar shows" className="p43-views" value={view} onChange={v => { setView(v); setDay(null) }} options={VIEWS.map(v => ({ key: v.key, label: (phone && v.short) || v.label }))} />
          <Month d={cur} lost={lost} monthly={d.me.how === 'monthly'} today={d.today} month={month} view={view} day={day} onDay={setDay} narrow={phone || !!look} />
        </section>
        <aside className="p43-side">
          {asks.length > 0 && !readOnly && <Asks asks={asks} tools={tools} />}
          {unsure.length > 0 && <Fold title={`We can’t estimate ${deals(unsure.length)} yet`} open={asks.length === 0 && !cover} name="unsure">{unsure.map(i => <Deal key={i.key} i={i} {...tools} />)}</Fold>}
          {outs.length > 0 && <Fold title={`Dropped out (${outs.length})`} open name="out">{outs.map(i => <Deal key={i.key} i={i} {...tools} />)}</Fold>}
          {twice.length > 0 && !readOnly && <Fold title={`Left out, counted twice (${twice.length})`} name="twice">{twice.map(i => <div key={i.key} className="p43-deal"><div className="p43-row"><p><b>{nameOf(i)}</b><small>{factsOf(i)}</small></p></div><button type="button" className="p43-change" disabled={busy} onClick={() => act(m => api.mark(i.key, { state: 'fine' }, m), 'Back on your list')}>Put it back</button></div>)}</Fold>}
        </aside>
      </div>
      <Day day={day} view={view} d={cur} onClose={() => setDay(null)} tools={tools} />
      <How open={how} onClose={closeHow} {...tools} phone={phone} />
    </div>
  )
}

// P1283: said once, instead of the same line on every deal.
const some = l => listOf(l.length > 6 ? [...l.slice(0, 5), `${l.length - 5} more`] : l)
function Cover({ c }) {
  return <p className="p43-cover" data-pay-cover={c.n}><b>{c.have.length ? `We can estimate ${listOf(c.have)} so far.` : 'We can’t estimate any carrier yet.'}</b> {some(c.coming)} {c.coming.length === 1 ? 'is' : 'are'} coming. A carrier opens once 3 real payments from it match our math. Submitted, Drafts and Paid work for all of them.</p>
}

function Total({ d, month, on }) {
  const { paid, expected, late, unsure } = d.sums, all = paid + expected, share = all > 0 ? Math.max(0, Math.min(100, (paid / all) * 100)) : 0
  const more = [late > 0 && `${deals(late)} should be in by now, not counted here`, unsure > 0 && `${unsure} we can’t put a number on yet`].filter(Boolean).join(' · ')
  // another month's numbers are never shown under this month's name, so they're blank until it's here
  return (
    <div className={`p43-total${on ? '' : ' is-wait'}`} data-pay-total={all.toFixed(2)} aria-hidden={!on || undefined}>
      <p className="p43-sum"><b className="tp-money p43-big">{money(all)}</b><small>{expected > 0 ? paid > 0 ? 'Paid plus expected, an estimate' : 'Expected, an estimate' : `Paid in ${monthWord(month).split(' ')[0]}`}</small></p>
      {all > 0 && <div className="p43-bar" aria-hidden="true"><i className="is-paid" style={{ width: `${share}%` }} /><i className="is-exp" style={{ width: `${100 - share}%` }} /></div>}
      <dl>
        <div><dt><i className="p43-dot is-paid" aria-hidden="true" />Paid</dt><dd className="tp-money" data-pay-paid>{money(paid)}</dd></div>
        <div><dt><i className="p43-dot is-exp" aria-hidden="true" />Expected <em>estimate</em></dt><dd className="tp-money" data-pay-expected>{money(expected)}</dd></div>
      </dl>
      {more ? <p className="p43-more">{more}</p> : all === 0 && <p className="p43-more">Nothing paid or due in {monthWord(month).split(' ')[0]} so far.</p>}
    </div>
  )
}

function Month({ d, lost, monthly, today, month, view, day, onDay, narrow }) {
  const cells = useMemo(() => trimGrid(monthGrid(Number(month.slice(0, 4)), Number(month.slice(5, 7)))), [month]), days = useMemo(() => daysOf(d, view), [d, view]), t = totalOf(d, view, month)
  const word = { sold: 'AP submitted', draft: 'AP drafting', pay: 'estimated', paid: 'paid' }[view]
  return <>
    <div className="p43-dow" aria-hidden="true">{DOW.map(x => <span key={x}>{x}</span>)}</div>
    <div className={`p43-grid is-${view}`}>
      {cells.map(c => {
        const x = c.inMonth ? days[c.iso] : null, late = x && view === 'pay' && x.rows.some(i => i.how === 'late')
        const cls = `p43-day${c.inMonth ? '' : ' is-away'}${c.iso === today ? ' is-today' : ''}${x ? ' has' : ''}${x?.soft ? ' is-soft' : ''}${late ? ' is-late' : ''}${x && x.n < 0 ? ' is-back' : ''}${day === c.iso ? ' is-on' : ''}`
        if (!x) return <div key={c.iso} className={cls}><span>{c.n}</span></div>
        return <button key={c.iso} type="button" className={cls} data-day={c.iso} aria-label={`${longDay(c.iso)}: ${x.soft ? `${deals(x.rows.length)}, no number yet` : `${money(x.n)} ${word}, ${deals(x.rows.length)}`}`} aria-haspopup="dialog" onClick={() => onDay(c.iso)}><span>{c.n}</span><b className="tp-money">{x.soft ? '?' : tile(x.n, narrow)}</b></button>
      })}
    </div>
    <p className="p43-key">{!d ? lost ? 'That month didn’t load.' : 'Loading that month' : t.count ? view === 'pay' ? 'Every number here is an estimate. Tap a day to see its policies.' : <><b className="tp-money">{view === 'paid' ? money(t.n) : whole(t.n)}</b> {word} in {monthWord(month).split(' ')[0]}, {view === 'paid' ? deals(t.count, 'payment', 'payments') : deals(t.count)}. Tap a day to see them.</> : view === 'pay' && monthly ? 'You’re paid month by month. We only work out each policy’s first month for now.' : EMPTY[view]}</p>
  </>
}

function Day({ day, view, d, onClose, tools }) {
  const x = day && d ? daysOf(d, view)[day] : null, v = VIEWS.find(y => y.key === view)
  return (
    <Drawer open={!!x} onClose={onClose} title={day ? longDay(day) : ''} sub={x ? `${v.label}: ${x.soft ? 'no number yet' : view === 'pay' ? `${money(x.n)}, an estimate` : view === 'paid' ? money(x.n) : `${whole(x.n)} AP`}` : ''}>
      <div className="p43-list" data-pay-day={day}>{(x?.rows || []).map(i => (view === 'paid' ? <PaidRow key={i.id} p={i} {...tools} /> : <Deal key={i.key} i={i} view={view} {...tools} />))}</div>
    </Drawer>
  )
}
function PaidRow({ p, d, api, act, busy, readOnly }) {
  return <div className="p43-deal" data-pay-event={p.id}><div className="p43-row"><p><b>{nameOf(p)}</b><small>{factsOf(p)}</small></p><b className={`tp-money p43-n${p.amt < 0 ? ' is-back' : ' is-paid'}`}>{money(p.amt)}</b></div><p className="p43-why">{paidWord(p, d.today)}</p>
    {p.by === 'me' && !readOnly && <button type="button" className="p43-change" disabled={busy} onClick={() => act(m => api.mark(p.key, { unpaid: true }, m), 'Taken back')}>It didn’t pay</button>}</div>
}

// One deal: what it should pay, why, when. What it needs from them is right there; anything else is behind Change something.
function Deal({ i, d, api, act, busy, readOnly, cover, view = 'pay' }) {
  const [more, setMore] = useState(false), [tool, setTool] = useState(null), quiet = !!cover && i.no === 'carrier' && i.how === 'unsure', no = noOf(i, d.fit), out = i.how === 'out', done = i.how === 'paid', share = i.kind === 'override', when = !out && !done && whenOf(i, d)
  const mark = (p, said) => act(m => api.mark(i.key, p, m), said).then(ok => { if (ok) { setTool(null); setMore(false) } }), flip = t => setTool(x => (x === t ? null : t))
  const n = view === 'sold' || view === 'draft' ? <b className="tp-money p43-n">{i.ap ? whole(i.ap) : '—'}<em>AP</em></b> : i.how === 'paid' ? <Chip tone="green">Paid</Chip> : out ? <b className="tp-money p43-n is-gone">{i.est ? money(i.est.net) : ''}</b> : i.est ? <b className="tp-money p43-n">{money(i.amt ?? i.est.net)}<em>estimate</em></b> : quiet ? <b className="tp-money p43-n is-none" aria-label="No estimate yet">—</b> : null
  const can = !readOnly && !done, late = slow(i, d), askProduct = i.no === 'product', askDraft = !i.draft && !!i.est, owes = d.me.owe > 0 || i.owed > 0 || d.real?.balance < 0
  return (
    <div className={`p43-deal${out ? ' is-out' : ''}`} data-pay-deal={i.key} data-how={i.how}>
      <div className="p43-row"><p><b>{nameOf(i)}</b><small>{factsOf(i)}</small></p>{n}</div>
      {out ? <p className="p43-why"><strong>{outWord(i, d.today)}.</strong>{i.eterna && i.word ? ` Eterna says “${i.word}”.` : ''} {i.est ? 'Not counted any more.' : ''}</p>
        : quiet ? null : no ? <p className="p43-why"><strong>{no[0]}{no[0].endsWith('?') ? '' : '.'}</strong> {no[1]}</p> : done && !i.est ? <p className="p43-why">This one paid.</p> : <p className="p43-why">{whyOf(i)}.{i.owed ? ` ${money(i.owed)} goes to what you owe Eterna first.` : ''}{i.est?.checked === false ? ' We haven’t checked this product against a real payment.' : ''}{i.state === 'risk' ? ' They missed a payment.' : ''}</p>}
      {when && (!no || !i.draft) && <p className="p43-when">{when}{i.eterna && i.word && i.how !== 'paid' ? ` Eterna says “${i.word}”.` : ''}</p>}
      {/* a leader's own share of a teammate's deal: only whether it came in */}
      {can && !out && share && i.est && <div className="p43-acts"><button type="button" className={late ? 'tp-primary fx-accent' : 'tp-btn ov-ghost'} disabled={busy} aria-expanded={tool === 'paid'} onClick={() => flip('paid')}>It paid</button></div>}
      {can && !out && !share && <>
        {late && <div className="p43-acts"><button type="button" className="tp-primary fx-accent" disabled={busy} aria-expanded={tool === 'paid'} onClick={() => { setMore(false); flip('paid') }}>It paid</button><button type="button" className="tp-btn ov-ghost" aria-expanded={tool === 'fell'} onClick={() => { setMore(false); flip('fell') }}>It fell through</button></div>}
        {askProduct && <PickProduct i={i} api={api} busy={busy} onPick={p => mark({ product: p }, 'Got it')} />}
        {askDraft && <DayForm label="First draft day" busy={busy} onSave={v => mark({ draft: v }, 'Got it')} />}
        <button type="button" className="p43-change" aria-expanded={more} onClick={() => { setMore(m => !m); setTool(null) }}>{more ? 'Never mind' : 'Change something'}</button>
        {more && <div className="p43-acts">
          {!late && <button type="button" className="tp-btn ov-ghost" aria-expanded={tool === 'paid'} onClick={() => flip('paid')}>It paid</button>}
          {i.product && i.no !== 'carrier' && <button type="button" className="tp-btn ov-ghost" aria-expanded={tool === 'product'} onClick={() => flip('product')}>Wrong product</button>}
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
function PickProduct({ i, api, busy, onPick }) {
  const [list, setList] = useState(null), [bad, setBad] = useState(false)
  useEffect(() => { let on = true; api.products(i.carrier).then(l => on && setList(l || []), () => on && setBad(true)); return () => { on = false } }, [api, i.carrier])
  if (bad) return <p className="p43-why" role="alert">The list didn’t load. Close this and try again.</p>
  return <div className="p43-form"><Select label={`${i.carrier} product`} value={i.product || ''} disabled={!list || busy} placeholder={list ? 'Pick the product' : 'One moment'} onChange={onPick} options={(list || []).map(p => ({ value: p, label: p }))} /></div>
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
function Setup({ api, act, busy }) {
  return <section className="fx-tile p43-box p43-setup" aria-labelledby="p43-setup" data-pay-setup><h3 id="p43-setup">What’s your comp level?</h3><p>It’s on your Eterna home page, next to Comp. Nobody else can see it here, not even your leader.</p>
    <LevelForm busy={busy} onSave={v => act(m => api.set(v, m), 'Saved. Your estimates are in')} /></section>
}
function LevelForm({ now, today, busy, onSave }) {
  const [level, setLevel] = useState(now ? String(now.level) : ''), [program, setProgram] = useState(now?.program || ''), [from, setFrom] = useState(today || '')
  const same = now && String(now.level) === level && now.program === program
  return <div className="p43-form is-level"><Field label="Comp level"><Select label="Comp level" value={level} search={false} placeholder="Pick one" onChange={setLevel} options={LEVELS.map(l => ({ value: String(l), label: String(l) }))} /></Field>
    <Field label="Program"><Select label="Program" value={program} search={false} placeholder="Pick one" onChange={setProgram} options={PROGRAMS.map(p => ({ value: p, label: p }))} /></Field>
    {now && !same && <Field label="Starting" hint="Older deals keep the level they were sold at."><input className="tp-input" type="date" value={from} onChange={e => setFrom(e.target.value)} aria-label="Starting" /></Field>}
    {!same && <button type="button" className="tp-primary fx-accent" disabled={busy || !level || !program || (now && !from)} onClick={() => onSave({ level: Number(level), program, ...(now ? { from } : {}) })} data-pay-level>Save</button>}
    {now && !same && level && program && <button type="button" className="p43-change" disabled={busy} onClick={() => onSave({ level: Number(level), program, from: now.from })} data-pay-wrong>I picked the wrong one before</button>}</div>
}
function How({ open, onClose, d, api, act, busy, readOnly, phone }) {
  const [owe, setOwe] = useState(null), [sure, setSure] = useState(false), me = d.me, real = d.real || {}, oweN = Number(String(owe ?? '').replace(/[$,\s]/g, ''))
  const set = (p, said) => act(m => api.set(p, m), said), over = me.over || {}, gens = d.gens || []
  const step = (id, g) => { const o = { ...over }; delete o[id]; set({ over: g ? { ...o, [id]: Number(g) } : o }, 'Saved') }
  const close = () => { setSure(false); setOwe(null); onClose() }
  return (
    <Drawer open={open} onClose={close} title="How this works" sub="Your numbers, and how close they come">
      <div className="p43-howto" data-pay-howto>
        <section><h3>The math</h3><p>Your AP, times the comp your level gets on that product, times the part of the year Eterna pays up front, less what goes to your reserve. It should land the next working day after Eterna’s slip{d.timing?.days != null ? `, which comes about ${deals(d.timing.days, 'working day', 'working days')} after the first draft` : ''}.{d.timing?.sure ? '' : ' That timing is our best guess for now.'}</p></section>
        {!readOnly && me.set && <section><h3>Your level</h3><LevelForm key={JSON.stringify(me.now)} now={me.now} today={d.today} busy={busy} onSave={v => set(v, 'Saved')} />
          {me.levels.length > 1 && <ul className="p43-plain">{[...me.levels].reverse().map(l => <li key={l.from}>{l.level} on {l.program}{l.from > '2001' ? `, from ${dayWord(l.from, d.today)}` : ', before that'}</li>)}</ul>}
          <Rule title="Eterna pays me month by month" sub="Turn this on if you’re paid as earned, not months up front."><Switch label="Eterna pays me month by month" on={me.how === 'monthly'} onChange={v => !busy && set({ how: v ? 'monthly' : 'advance' }, 'Saved')} /></Rule>
          {!(real.yes && real.balance != null) && <form className="p43-form" onSubmit={e => { e.preventDefault(); if (owe !== null && oweN >= 0) set({ owe: oweN }, 'Saved').then(ok => ok && setOwe(null)) }}><Field label="What you owe Eterna right now" hint="A balance below zero is paid off before anything lands."><input className="tp-input tm-mono" inputMode="decimal" value={owe ?? String(me.owe || 0)} onChange={e => setOwe(e.target.value)} aria-label="What you owe Eterna right now" data-pay-owe /></Field>{owe !== null && oweN !== Number(me.owe || 0) && <button type="submit" className="tp-primary fx-accent" disabled={busy || !(oweN >= 0)}>Save</button>}</form>}</section>}
        {!readOnly && d.leader && d.people && <section data-pay-over><h3>Your overrides</h3>
          {gens.length ? <p>Whose deals pay you, and how did they come in? Only your share shows here. Their pay and comp level never do.</p> : <p>On {me.now?.program && me.now.program !== 'Not sure' ? me.now.program : 'most programs'}, an override is the gap between two comp levels. We don’t work those out, so nobody’s level ever shows.</p>}
          {gens.length > 0 && (d.people.length ? <div className="p43-people">{d.people.map(p => <div key={p.id} className="p43-person"><span>{p.name}</span><Select label={`How ${p.name} came in`} value={String(over[p.id] || '')} search={false} disabled={busy} placeholder="No override" onChange={g => step(p.id, g)} options={[{ value: '', label: 'No override' }, ...gens.map(g => ({ value: String(g.gen), label: `${g.pct}%, ${STEPS[g.gen] || `${g.gen} steps down`}` }))]} /></div>)}</div> : <p>Nobody on your team has posted a deal yet.</p>)}</section>}
        <section><h3>How close we come</h3><p>We run the same math on real Eterna payments, with no names. Under 95% close, we don’t show a number.</p>
          <ul className="p43-fit">{d.fit.map(f => <li key={f.carrier} data-fit={f.ok ? 'yes' : 'no'}>{f.ok ? <Check size={16} aria-label="We estimate this one" /> : <CircleX size={16} aria-label="We can’t estimate this one yet" />}<span><b>{f.carrier}</b><small>{f.ok ? fitWord(f) : [f.n || !f.note ? fitWord(f) : null, f.note].filter(Boolean).join('. ')}</small></span></li>)}</ul></section>
        {real.open && !readOnly && <section data-pay-real={real.yes ? 'yes' : 'no'}><h3>Your real numbers from Eterna</h3>
          <Rule title="Bring in my real pay" sub="Twice a day we read your own slips, balance and reserve in Eterna and show them here. Only you see them. Turn this off and they’re erased."><Switch label="Bring in my real pay" on={!!real.yes} onChange={v => !busy && act(m => api.real(v, m), v ? 'On. Your first numbers come with the next update' : 'Off, and erased')} /></Rule>
          {real.yes && <dl className="p43-real"><div><dt>Balance</dt><dd className="tp-money">{real.balance != null ? money(real.balance) : '—'}</dd></div><div><dt>Reserve</dt><dd className="tp-money">{real.reserve != null ? money(real.reserve) : '—'}</dd></div></dl>}
          {real.yes && <p>{real.at ? `Last update ${new Date(real.at).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}.` : 'Nothing has come in yet.'}</p>}</section>}
        <section data-pay-looks={d.looks.length}><h3>Who can see this</h3><p>You. Not your leader, not your team, and it’s never in Activity. If somebody at Ohvara opens it to help you, they have to say why, and it’s listed here.</p>
          {d.looks.length ? <ul className="p43-plain">{d.looks.map(l => <li key={l.at}><b>{l.by || 'Ohvara'}</b>, {new Date(l.at).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}: {l.why}</li>)}</ul> : <p className="p43-none">Nobody has opened it.</p>}</section>
        {!readOnly && me.set && <section><h3>Start over</h3>{sure ? <><p>This erases your level, what you said about your deals{real.yes ? ', and Eterna’s numbers' : ''}. Your deals stay.</p><div className="p43-acts"><button type="button" className="tp-btn ov-ghost tp-danger" disabled={busy} onClick={() => act(m => api.erase(m), 'Erased').then(ok => ok && close())} data-pay-erase>Yes, erase it</button><button type="button" className="tp-btn ov-ghost" onClick={() => setSure(false)}>Keep it</button></div></> : <button type="button" className="p43-change" onClick={() => setSure(true)}>Erase my pay info</button>}</section>}
        {phone && <span className="p43-end" aria-hidden="true" />}
      </div>
    </Drawer>
  )
}
const Rule = ({ title, sub, children }) => <div className="p43-rule"><span><b>{title}</b><small>{sub}</small></span>{children}</div>
