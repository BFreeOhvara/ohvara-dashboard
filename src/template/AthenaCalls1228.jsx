import { useCallback, useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Phone, UserPlus } from 'lucide-react'
import { Field, Switch, useNote } from './kit'
import { Select } from './Select'
import { paths } from './paths'
import { dayDate } from '../lib/tracker1223.js'
import { clock } from '../lib/athena1224.js'
import { prettyPhone, timeWord } from '../lib/athenaCall1228.js'
import { isNativeApp, openExternal } from '../lib/native'
import { closeAthena } from './useAthena1224'

// P1228 (Brayden, Dec 22) — Athena's phone calls. A leader turns them on for themself (what they agree to is on the screen
// and kept), picks days and a time, and can call her back. Who may be called, and when, is decided by the server (363).
const WEEK = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
const TIMES = Array.from({ length: 26 }, (_, i) => ({ value: 480 + i * 30, label: timeWord(480 + i * 30) }))
const HOW = { answered: 'you talked', no_answer: 'no answer', voicemail: 'voicemail', busy: 'busy', failed: 'didn’t connect' }

export default function AthenaCalls({ a, prefs }) {
  const note = useNote(); const nav = useNavigate()
  const [c, setC] = useState(null)
  const [busy, setBusy] = useState(false)
  const load = useCallback(() => a.api.calls.home().then(setC, e => setC({ error: e.message })), [a.api])
  useEffect(() => { load() }, [load])
  const set = async (p, done) => {
    if (busy) return
    setBusy(true)
    try { setC(await a.api.calls.set(p)); if (done) note(done) } catch (e) { note.bad(e.message || 'That didn’t work. Try again.'); load() } finally { setBusy(false) }
  }
  if (!c || (!c.error && !c.ready)) return null
  if (c.error) return <p className="tp-sub" role="alert">Phone calls didn’t load. {c.error}</p>
  const times = TIMES.filter(t => !prefs.on || t.value > prefs.hour * 60)
  const save = c.number ? a.api.calls.card(c.number, a.name) : null
  return (
    <section className="at-prefs" data-athena-calls={c.on ? 'on' : 'off'} aria-label="Phone calls">
      <div className="at-row"><span className="tp-grow"><b>Phone calls</b><small>{a.name} calls you about what you haven’t answered yet. About two minutes, once a day at most. Nothing open means no call.</small></span>
        {c.on && <Switch on onChange={() => set({ on: false }, 'Calls are off')} label="Phone calls" />}</div>
      {!c.on && (!c.cell ? <div className="at-card"><p className="tp-sub tp-grow">First verify your cell. {a.name} only calls and answers that number.</p>
        <button type="button" className="tp-btn ov-ghost sm" onClick={() => { closeAthena(); nav(paths.settings()) }}>Verify my cell</button></div>
        : <div className="at-agree">
          {c.new_cell && <p className="tp-sub"><b>Your cell changed, so calls stopped.</b> Agree again for the new number.</p>}
          <p className="tp-sub" data-words>{c.words}</p>
          <button type="button" className="tp-btn tp-primary" disabled={busy} onClick={() => set({ on: true, words: c.words }, 'Calls are on')}>I agree, turn on calls</button>
        </div>)}
      {c.on && <>
        <Field label="Call me at"><Select label="Call me at" value={c.at} onChange={at => set({ at })} search={false} options={times.some(t => t.value === c.at) ? times : [{ value: c.at, label: timeWord(c.at) }, ...times]} /></Field>
        <div className="at-days" role="group" aria-label="Days for calls">{WEEK.map((w, i) => { const on = c.days.includes(i); return <button key={w} type="button" className={`fx-pillbtn${on ? ' is-on' : ''}`} aria-pressed={on} disabled={busy || (on && c.days.length === 1)} onClick={() => set({ days: on ? c.days.filter(d => d !== i) : [...c.days, i].sort() })}>{w}</button> })}</div>
        <p className="tp-sub">{c.limit ? 'This month’s call limit is used up. Your check-ins still come here in writing.' : <>Never between 9 PM and 8 AM. You can also just say “stop calling me”.{c.last && ` Last call: ${lastWord(c.last)}.`}</>}</p>
      </>}
      {c.number && <div className="at-card at-line">
        <span className="tp-grow"><b className="tm-mono">{prettyPhone(c.number)}</b><small>{c.cell ? `Call ${a.name} from your cell ending ${c.cell}. Save the number so you know who’s calling.` : 'Works once your cell is verified.'}</small></span>
        <span className="at-line-b">
          <a className="fx-pillbtn" href={`tel:${c.number}`}><Phone size={15} aria-hidden="true" />Call</a>
          <a className="fx-pillbtn" href={save} download={`${a.name}.vcf`} data-save-contact onClick={e => { if (isNativeApp()) { e.preventDefault(); openExternal(save) } }}><UserPlus size={15} aria-hidden="true" />Save contact</a>
        </span>
      </div>}
    </section>
  )
}
const lastWord = l => { const v = new Date(l.at).toLocaleString('sv-SE').replace(' ', 'T'); return `${dayDate(v.slice(0, 10))} at ${clock(v)}, ${l.direction === 'in' ? 'you called' : HOW[l.outcome] || 'didn’t connect'}` }
