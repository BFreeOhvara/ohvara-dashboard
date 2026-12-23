import { useState } from 'react'
import { CalendarDays, ChevronLeft, ChevronRight, Check, Pencil } from 'lucide-react'
import { Drawer, Field, Seg } from './kit'
import { Select } from './Select'
import { Pair } from './Pair1181'
import { US_STATES } from '../lib/usStates'
import {
  YEARS, startForm, missingFacts, joinErrors, byDay, monthOf, shiftMonth, monthName, monthGrid, longDay, dayKey, timeText,
  shortWhen, longWhen, zoneText, myZone, STEPS, stepOf,
} from '../lib/join1232'
import { phoneShown } from '../lib/recruit1210'
import './join1232.css'

// P1232 (Brayden, Dec 22) — Join our team: a short application (what we know is already filled in), then the same month
// calendar as saintimperialgroup.com to book the 15-minute call. `join` = useJoinTeam() (teamJoin1180.jsx).

const YESNO = [{ key: 'yes', label: 'Yes' }, { key: 'no', label: 'No' }]
const ASK = { name: 'Name', email: 'Email', phone: 'Cell phone', states: 'State' }

// Where they are, on the card: Apply → Pick a time → Call → We review → You're in.
export function JoinSteps({ state }) {
  const at = stepOf[state]
  if (at == null || at === 0) return null
  return (
    <ol className="j32-steps" aria-label="Where you are">
      {STEPS.map((s, i) => <li key={s} className={i < at ? 'is-done' : i === at ? 'is-now' : ''} aria-current={i === at ? 'step' : undefined}><i>{i < at && <Check size={11} aria-hidden="true" />}</i>{s}</li>)}
    </ol>
  )
}

export function JoinSheet({ join }) {
  const { sheet, close, view } = join
  if (sheet === 'confirm') return <AcceptSheet join={join} />
  return sheet === 'apply' ? <ApplySheet key="apply" join={join} onClose={close} me={view?.me} /> : <PickSheet key="pick" join={join} open={sheet === 'pick'} onClose={close} />
}

function ApplySheet({ join, onClose, me }) {
  const [f, setF] = useState(() => startForm(me))
  const [asks] = useState(() => missingFacts(startForm(me)))
  const [edit, setEdit] = useState(false)
  const [tried, setTried] = useState(false)
  const [err, setErr] = useState('')
  const errs = joinErrors(f)
  const set = (k, v) => setF(x => ({ ...x, [k]: v }))
  const show = k => edit || asks.includes(k)
  const hint = k => (tried ? errs[k] : undefined)
  const go = async () => {
    setTried(true); setErr('')
    if (Object.keys(errs).length) { if (['name', 'email', 'phone', 'states', 'npn'].some(k => errs[k])) setEdit(true); return }
    try { await join.apply(f) } catch (e) { setErr(e.message) }
  }
  const known = [['name', `${f.first} ${f.last}`.trim()], ['email', f.email], ['phone', phoneShown(f.phone)], ['states', f.states.join(', ')]].filter(([k, v]) => v && !asks.includes(k))
  return (
    <Drawer open onClose={onClose} title="Join our team" sub="Step 1 of 2: about you. Next, pick a call time."
      footer={<Pair><button type="button" className="tp-primary fx-accent" disabled={join.busy} onClick={go} data-join="next">{join.busy ? 'Sending…' : 'Next: pick a call time'}</button><button type="button" className="tp-btn ov-ghost" onClick={onClose}>Cancel</button></Pair>}>
      <div className="j32-form">
        <p className="j32-free">Joining is free. Applying doesn’t change your plan or your bill.</p>
        {!edit && known.length > 0 && (
          <section className="j32-known" aria-label="From your account">
            <header><b>From your account</b><button type="button" className="fx-pillbtn" onClick={() => setEdit(true)}><Pencil size={13} aria-hidden="true" />Edit</button></header>
            <dl>{known.map(([k, v]) => <div key={k}><dt>{k === 'states' ? (f.states.length > 1 ? 'States' : 'State') : ASK[k]}</dt><dd>{v}</dd></div>)}{f.npn && <div><dt>NPN</dt><dd className="tp-num">{f.npn}</dd></div>}</dl>
          </section>
        )}
        {show('name') && <div className="j32-two"><Field label="First name" hint={hint('name')}><input className="tp-input" value={f.first} maxLength={60} autoComplete="given-name" onChange={e => set('first', e.target.value)} /></Field><Field label="Last name"><input className="tp-input" value={f.last} maxLength={60} autoComplete="family-name" onChange={e => set('last', e.target.value)} /></Field></div>}
        {show('email') && <Field label="Email" hint={hint('email')}><input className="tp-input" type="email" value={f.email} maxLength={254} autoComplete="email" onChange={e => set('email', e.target.value)} /></Field>}
        {show('phone') && <Field label="Cell phone" hint={hint('phone') || 'We call this number'}><input className="tp-input tp-num" type="tel" inputMode="tel" value={f.phone} autoComplete="tel" onChange={e => set('phone', e.target.value)} /></Field>}
        {show('states') && <div className="tp-field"><span>State you live in</span><Select label="State you live in" value={f.states[0] || ''} onChange={v => set('states', [v, ...f.states.filter(s => s !== v)])} options={US_STATES.map(s => ({ value: s.code, label: s.name }))} search />{hint('states') && <small>{hint('states')}</small>}</div>}
        <div className="tp-field"><span>Are you licensed in life insurance?</span><Seg label="Licensed in life insurance" value={f.licensed} onChange={v => set('licensed', v)} options={[{ key: 'yes', label: 'Yes' }, { key: 'no', label: 'Not yet' }]} />{hint('licensed') && <small>{hint('licensed')}</small>}</div>
        {(edit || (f.licensed === 'yes' && !me?.npn)) && <Field label="NPN (if you have it handy)" hint={hint('npn')}><input className="tp-input tp-num" inputMode="numeric" value={f.npn} onChange={e => set('npn', e.target.value.replace(/\D/g, '').slice(0, 10))} /></Field>}
        <div className="tp-field"><span>Years in insurance</span><Select label="Years in insurance" value={f.years} onChange={v => set('years', v)} options={YEARS} />{hint('years') && <small>{hint('years')}</small>}</div>
        <div className="tp-field"><span>Contracted with another agency right now?</span><Seg label="Contracted with another agency" value={f.contracted} onChange={v => set('contracted', v)} options={YESNO} />{hint('contracted') && <small>{hint('contracted')}</small>}</div>
        {f.contracted === 'yes' && <Field label="Which one? (optional)"><input className="tp-input" value={f.contracted_with} maxLength={80} onChange={e => set('contracted_with', e.target.value)} /></Field>}
        <Field label="Why do you want to join? (optional)"><textarea className="tp-input" rows={3} maxLength={600} value={f.why} onChange={e => set('why', e.target.value)} /></Field>
        {err && <p className="j32-err" role="alert">{err}</p>}
      </div>
    </Drawer>
  )
}

function PickSheet({ join, open, onClose }) {
  const tz = myZone()
  const { view, state } = join
  const days = byDay(view?.slots, tz)
  const keys = [...days.keys()]
  const [day, setDay] = useState(null)
  const [pick, setPick] = useState(null)
  const [month, setMonth] = useState(null)
  const [done, setDone] = useState(null)
  const [err, setErr] = useState('')
  const moving = state === 'booked' && !done
  const m0 = keys.length ? monthOf(keys[0]) : null, m1 = keys.length ? monthOf(keys[keys.length - 1]) : null
  const ym = month && month >= m0 && month <= m1 ? month : m0
  const today = dayKey(new Date().toISOString(), tz)
  const sel = day && days.get(day)
  const shut = () => { onClose(); setDone(null); setDay(null); setPick(null); setErr('') }
  const book = async () => {
    setErr('')
    try { await join.book(pick, tz); setDone(pick) } catch (e) { setErr(e.message); setPick(null) }
  }
  if (done) {
    return (
      <Drawer open={open} onClose={shut} title="You’re booked" footer={<button type="button" className="tp-primary fx-accent" onClick={shut}>Done</button>}>
        <div className="j32-done"><span className="j32-ok"><Check size={26} aria-hidden="true" /></span><b>{longWhen(done, tz)}</b>
          <p>A Team Leader calls {phoneShown(view?.app?.phone || view?.me?.phone) || 'the number on your application'}. We emailed you the details. You can move or cancel it from Billing.</p></div>
      </Drawer>
    )
  }
  return (
    <Drawer open={open} onClose={shut} title={moving ? 'Pick a new time' : 'Pick a call time'} sub={moving ? `Now: ${longWhen(view.app.call.at, tz)}` : 'Step 2 of 2: a 15-minute call with a Team Leader. They call you.'}
      footer={keys.length ? <Pair><button type="button" className="tp-primary fx-accent" disabled={!pick || join.busy} onClick={book} data-join="book">{join.busy ? 'Booking…' : pick ? `Book ${shortWhen(pick, tz)}` : 'Pick a day, then a time'}</button><button type="button" className="tp-btn ov-ghost" onClick={shut}>{moving ? 'Keep my time' : 'Later'}</button></Pair> : <button type="button" className="tp-primary fx-accent" onClick={shut}>Done</button>}>
      {!keys.length ? <p className="j32-free">Your application is in. There are no open call times right now, so a Team Leader will reach out to set one up.</p> : (
        <div className="j32-cal">
          <div className="j32-mh">
            <button type="button" className="fx-x" aria-label="Previous month" disabled={ym <= m0} onClick={() => setMonth(shiftMonth(ym, -1))}><ChevronLeft size={18} /></button>
            <b aria-live="polite">{monthName(ym)}</b>
            <button type="button" className="fx-x" aria-label="Next month" disabled={ym >= m1} onClick={() => setMonth(shiftMonth(ym, 1))}><ChevronRight size={18} /></button>
          </div>
          <div className="j32-wk" aria-hidden="true">{['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'].map(d => <span key={d}>{d}</span>)}</div>
          <div className="j32-days" role="group" aria-label={`Days in ${monthName(ym)}`}>
            {monthGrid(ym).map((k, i) => (!k ? <span key={`p${i}`} /> : days.has(k)
              ? <button key={k} type="button" className={`j32-d${k === day ? ' is-on' : ''}${k === today ? ' is-today' : ''}`} aria-pressed={k === day} aria-label={`${longDay(k)}, ${days.get(k).length} open`} onClick={() => { setDay(k); setPick(null); setErr('') }}>{Number(k.slice(8))}</button>
              : <span key={k} className="j32-d is-off" aria-hidden="true">{Number(k.slice(8))}</span>))}
          </div>
          {sel ? (
            <div className="j32-times" key={day}>
              <p><b>{longDay(day)}</b><span>{sel.length} open · {zoneText(sel[0], tz)}</span></p>
              <div role="radiogroup" aria-label={`Times on ${longDay(day)}`}>{sel.map(s => <button key={s} type="button" role="radio" aria-checked={s === pick} className={`j32-t${s === pick ? ' is-on' : ''}`} onClick={() => setPick(s)}>{timeText(s, tz)}</button>)}</div>
            </div>
          ) : <p className="j32-hint"><CalendarDays size={18} aria-hidden="true" />Pick a day to see its open times</p>}
          {err && <p className="j32-err" role="alert">{err}</p>}
        </div>
      )}
    </Drawer>
  )
}

// They're in: what changes, said plainly, before they say yes.
function AcceptSheet({ join }) {
  const [err, setErr] = useState('')
  const go = async () => { setErr(''); try { await join.accept() } catch (e) { setErr(e.message) } }
  return (
    <Drawer open onClose={join.close} center title={`Join ${join.team}?`}
      footer={<Pair><button type="button" className="tp-primary fx-accent" disabled={join.busy} onClick={go} data-join="accept">{join.busy ? 'Joining…' : 'Join the team'}</button><button type="button" className="tp-btn ov-ghost" onClick={join.close}>Not yet</button></Pair>}>
      <ul className="j32-gets">
        <li><Check size={15} aria-hidden="true" />Team prices start with your next bill. Nothing is charged or refunded today.</li>
        <li><Check size={15} aria-hidden="true" />What you have now stays on: your campaign, your leads and your clients.</li>
        <li><Check size={15} aria-hidden="true" />Team Leaders can see your numbers and coach your calls.</li>
        <li><Check size={15} aria-hidden="true" />There’s no team fee.</li>
      </ul>
      {err && <p className="j32-err" role="alert">{err}</p>}
    </Drawer>
  )
}
