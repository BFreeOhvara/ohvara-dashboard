import { useEffect, useRef, useState } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { BadgeCheck, ChevronDown, Phone, ShieldAlert, ShieldCheck } from 'lucide-react'
import { Field } from './kit'
import { CarrierSelect } from './CarrierSelect'
import { paths } from './paths'
import { formatPhone, telOf } from './phoneMask'
import { callWords, forClient, forSheet, lineOf, nameOf, oldOf, split, wordsFor } from '../lib/oldPolicy1250.js'
import { useAct, useOldPolicies } from './useOldPolicy1250'
import { callStep } from '../lib/oldCall1281.js'
import { CallOn } from './OldCall1281'
import './oldPolicy1250.css'

// P1250 (Nate) — don't cancel the old policy too early. One small card per old policy a client is replacing: "don't cancel yet" until
// the new one is issued and paid, then one step. It sits on the client, on the sold call sheet, and in one list on Clients.
const when = at => new Date(at).toLocaleString('en-US', { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })
const ICON = { wait: ShieldAlert, bad: ShieldAlert, ok: BadgeCheck, quiet: ShieldCheck }

export function Card({ x, today, busy, act, named = false }) {
  const [form, setForm] = useState(null), [v, setV] = useState({}), [more, setMore] = useState(false)
  const w = wordsFor(x), Icon = ICON[w.tone], line = lineOf(x), set = k => e => setV(s => ({ ...s, [k]: e.target.value }))
  const open = (k, o = {}) => { setForm(f => (f === k ? null : k)); setV(o); setMore(false) }
  const go = async (a, p, said) => { if (await act(x, a, p, said)) { setForm(null); setMore(false) } }
  const paid = () => open('paid', { issued: x.issued || '', paid: x.paid || today }), done = early => open('done', { on: today, early })
  const settled = ['done', 'kept'].includes(x.state)
  // P1281: the call to cancel it, when they said Yes at the sale. 'ask' takes the place of "The new one is paid".
  const step = callStep(x), [book, setBook] = useState(false)
  const wentThrough = () => open('paid', { issued: x.issued || (x.pay_on && x.pay_on <= today ? x.pay_on : ''), paid: x.paid || (x.pay_on && x.pay_on <= today ? x.pay_on : today) })
  return (
    <div className={`o50 is-${w.tone}`} data-old={x.state} data-old-id={x.id}>
      <div className="o50-top"><Icon size={19} aria-hidden="true" />
        <p>{named && <small className="o50-who">{nameOf(x)}</small>}
          {/* P1272: an admin gave them this client. They only have this job, not the client's record, so the phone number is here. */}
          {x.given && <small data-old-given>Their agent left, so this one is yours now.{x.phone && <> <a href={telOf(x.phone)}>{formatPhone(x.phone)}</a></>}</small>}
          <b>{w.title}</b>{w.sub && <span>{w.sub}</span>}{oldOf(x) && <small>{oldOf(x)}</small>}</p>
      </div>

      {x.state === 'ok' && !x.submit && <p className="o50-next" data-old-next={x.ours ? 'ours' : 'mine'}>{x.couldnt && 'Our team couldn’t finish this one. '}{callWords(x, when)}
        {!x.ours && line.hours && <small>Open {line.hours}</small>}
        {!x.ours && !line.phone && <small>Their number is on the old policy or a bill.</small>}</p>}
      {x.state === 'ok' && x.submit && <p className="o50-next" data-old-next="submit">Add {x.first || 'your client'} to Servicing and our team makes this call.</p>}

      {step === 'ask' && <div className="o50-ask" data-old-paidask><p className="o50-next">Did {x.first ? `${x.first}’s` : 'their'} first payment go through?<small>Check it before you call {x.old_car || 'the old carrier'}. Not yet moves the call three working days.</small></p>
        <div className="o50-acts"><button type="button" className="tp-primary fx-accent" disabled={busy} aria-expanded={form === 'paid'} onClick={wentThrough} data-old-yes>Yes</button>
          <button type="button" className="tp-btn ov-ghost" disabled={busy} onClick={() => go('not_yet', { at: x.call.at }, x.moves >= 3 ? 'OK. Pick a new time for the call' : 'Moved three working days')} data-old-notyet>Not yet</button></div></div>}
      {!settled && !x.ours && (step || x.with_) && <CallOn x={x} step={step} busy={busy} act={act} />}
      {book && x.can && !x.want && <CallOn x={x} step={null} busy={busy} act={async (...a) => { const r = await act(...a); if (r) setBook(false); return r }} plain />}

      {!settled && <div className="o50-acts">
        {x.state === 'ok'
          ? x.submit ? <Link to={paths.submit()} className="tp-primary fx-accent">Add the servicing details</Link>
            : !x.ours && <>{line.phone && <a className="tp-primary fx-accent" href={telOf(line.phone)} data-old-call><Phone size={16} aria-hidden="true" />Call {line.phone}</a>}
              <button type="button" className={line.phone ? 'tp-btn ov-ghost' : 'tp-primary fx-accent'} disabled={busy} aria-expanded={form === 'done'} onClick={() => done(false)} data-old-done>It’s cancelled</button>
              {x.call?.today && !x.with_ && <button type="button" className="tp-btn ov-ghost" disabled={busy} onClick={() => go('no_answer', { at: x.call.at }, x.misses >= 3 ? 'OK. Pick a new time for the call' : `Moved to the next working day`)} data-old-noanswer>Didn’t answer</button>}</>
          : step !== 'ask' && <button type="button" className="tp-btn ov-ghost" disabled={busy} aria-expanded={form === 'paid'} onClick={paid} data-old-paid>{x.state === 'bad' ? 'It’s paid after all' : 'The new one is paid'}</button>}
        <button type="button" className="o50-more" aria-expanded={more} onClick={() => { setMore(m => !m); setForm(null) }} data-old-more>More</button>
      </div>}

      {more && !settled && <div className="o50-acts is-more" data-old-menu>
        <button type="button" className="fx-pillbtn" disabled={busy} onClick={() => go('keep', {}, 'Got it. They’re keeping the old one')}>They’re keeping it</button>
        {x.state === 'ok'
          ? <button type="button" className="fx-pillbtn" disabled={busy} onClick={paid}>Fix the dates</button>
          : <>{x.bad !== 'declined' && <button type="button" className="fx-pillbtn" disabled={busy} onClick={() => go('bad', { why: 'declined' })}>New one declined</button>}
            {x.bad !== 'withdrawn' && <button type="button" className="fx-pillbtn" disabled={busy} onClick={() => go('bad', { why: 'withdrawn' })}>New one withdrawn</button>}</>}
        {x.bad !== 'missed' && <button type="button" className="fx-pillbtn" disabled={busy} onClick={() => go('bad', { why: 'missed' })}>First payment missed</button>}
        {(x.state !== 'ok' || x.ours) && <button type="button" className="fx-pillbtn" disabled={busy} onClick={() => done(x.state !== 'ok')}>Already cancelled</button>}
        <button type="button" className="fx-pillbtn" disabled={busy} onClick={() => open('add', { carrier: '', number: '' })}>Add another old policy</button>
        {x.call && !x.with_ && <button type="button" className="fx-pillbtn" disabled={busy} onClick={() => go('off', {}, 'It’s off your calendar')} data-old-off>Take the call off my calendar</button>}
        {x.can && !x.want && !x.ours && <button type="button" className="fx-pillbtn" disabled={busy} onClick={() => { setBook(true); setMore(false) }} data-old-book>Book the call</button>}
      </div>}

      {form === 'paid' && <form className="o50-form" onSubmit={e => { e.preventDefault(); go('dates', { issued: v.issued, paid: v.paid }, v.issued && v.paid ? 'OK to cancel the old one now' : 'Saved') }} data-old-form="paid">
        <Field label="New policy issued"><input type="date" className="tp-input" max={today} value={v.issued} onChange={set('issued')} data-old-issued /></Field>
        <Field label="First payment cleared"><input type="date" className="tp-input" max={today} value={v.paid} onChange={set('paid')} data-old-cleared /></Field>
        <button type="submit" className="tp-primary fx-accent" disabled={busy || (!v.issued && !v.paid && !x.issued && !x.paid)}>Save</button>
      </form>}
      {form === 'done' && <form className="o50-form" onSubmit={e => { e.preventDefault(); go('done', { on: v.on, early: v.early }, 'Marked cancelled') }} data-old-form="done">
        {v.early && <p>The new one isn’t paid yet, so they may have no cover right now. Make sure its first payment goes through.</p>}
        <Field label="Cancelled on"><input type="date" className="tp-input" max={today} value={v.on} onChange={set('on')} data-old-on /></Field>
        <button type="submit" className="tp-primary fx-accent" disabled={busy || !v.on}>Save</button>
      </form>}
      {form === 'add' && <form className="o50-form" onSubmit={e => { e.preventDefault(); go('add', v, 'Added') }} data-old-form="add">
        <div className="tp-field"><span>Old carrier</span><CarrierSelect label="Old carrier" value={v.carrier} onChange={c => setV(s => ({ ...s, carrier: c }))} by="agent" /></div>
        <Field label="Policy number"><input className="tp-input" value={v.number} onChange={set('number')} maxLength={40} autoComplete="off" data-old-number /></Field>
        <button type="submit" className="tp-primary fx-accent" disabled={busy || !v.carrier}>Add</button>
      </form>}

      {x.state === 'kept' && <button type="button" className="o50-more" disabled={busy} onClick={() => go('cancel', {})} data-old-again>Cancel it after all</button>}
      {x.state === 'done' && x.done_by === 'agent' && <button type="button" className="o50-more" disabled={busy} onClick={() => go('undone', {})} data-old-undo>Not cancelled yet</button>}
    </div>
  )
}

// P1274: it couldn't load and there's nothing kept to show: say so. A "don't cancel yet" must never go missing quietly.
const Failed = ({ reload }) => <p className="o50-fail" role="alert" data-old-fail><span>Your old policies didn’t load.</span> <button type="button" onClick={reload}>Try again</button></p>

function Cards({ pick, fresh, className = '' }) {
  const d = useOldPolicies(), [busy, act] = useAct(d), { reload } = d
  const seen = useRef(fresh)
  useEffect(() => { if (seen.current !== fresh) { seen.current = fresh; reload() } }, [fresh, reload])
  const list = pick(d.data?.items)
  if (d.error && !d.data) return <Failed reload={reload} />
  if (!list.length) return null
  return <div className={`o50-set ${className}`.trim()} data-old-set={list.length}>{list.map(x => <Card key={x.id} x={x} today={d.data.today} busy={busy} act={act} />)}</div>
}
// On the client, computer and phone.
export const OldForClient = ({ id, className }) => <Cards pick={items => forClient(items, id)} className={className} />
// On a sold call sheet. `fresh`: the sheet changed, so read again.
export const OldForSheet = ({ id, fresh }) => <Cards pick={items => forSheet(items, id)} fresh={fresh} />

// On Clients, with or without Servicing: what's theirs to do, then what only waits.
export function MyOld() {
  const d = useOldPolicies(), [busy, act] = useAct(d)
  const [fold, setFold] = useState(null), [all, setAll] = useState(false)
  const box = useRef(null), loc = useLocation(), has = !!d.data?.items?.length
  const wants = new URLSearchParams(loc.search).get('old') === '1'
  useEffect(() => { if (has && wants) box.current?.scrollIntoView({ block: 'start' }) }, [has, wants, loc.key])
  const { now, waiting, ours } = split(d.data?.items), total = now.length + waiting.length + ours.length
  if (d.error && !d.data) return <Failed reload={d.reload} />
  if (!total) return null
  const row = x => <li key={x.id}><Card x={x} today={d.data.today} busy={busy} act={act} named /></li>
  const folded = (k, label, list) => list.length > 0 && <div className="o50-fold" data-old-fold={k}>
    <button type="button" className="t23-fold" aria-expanded={isOpen(k)} onClick={() => setFold(isOpen(k) ? 'none' : k)}>{label} ({list.length})<ChevronDown size={14} aria-hidden="true" /></button>
    {isOpen(k) && <ul>{list.map(row)}</ul>}</div>
  const isOpen = k => (fold ? fold === k : !now.length && k === (waiting.length ? 'wait' : 'ours'))
  return (
    <section ref={box} className="fx-tile o50-box" aria-labelledby="o50-h" data-old-list>
      <h2 id="o50-h"><ShieldAlert size={18} aria-hidden="true" />Old policies being replaced</h2>
      {now.length > 0 && <ul>{(all ? now : now.slice(0, 4)).map(row)}</ul>}
      {now.length > 4 && !all && <button type="button" className="t30-all" onClick={() => setAll(true)}>Show all {now.length}</button>}
      {folded('wait', 'Waiting for the new one to be paid', waiting)}
      {folded('ours', 'Our team is cancelling', ours)}
    </section>
  )
}
