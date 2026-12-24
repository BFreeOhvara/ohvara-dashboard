import { useCallback, useEffect, useState } from 'react'
import { Field, Switch, useNote } from './kit'
import { Select } from './Select'
import { TEAM } from '../hooks/teamReal'
import { SAMPLE_ATHENA } from './athenaSample1224.js'
import { CALLS_SHOWN, prettyPhone } from '../lib/athenaCall1228.js'

// P1224 — admins only, in the Tracker's settings: Athena on or off, her monthly limit and her name. Saves as you tap.
const money = c => `$${(Number(c || 0) / 100).toFixed(2)}`
const CAPS = [500, 1000, 2000, 5000, 10000].map(c => ({ value: c, label: `$${c / 100} a month` }))
export default function AthenaAdmin({ real }) {
  const note = useNote()
  const api = real ? TEAM.athena : SAMPLE_ATHENA
  const [d, setD] = useState(null)
  const [busy, setBusy] = useState(false)
  const [name, setName] = useState(null)
  const [c, setC] = useState(null)   // P1228: her phone calls (missing until the database has them)
  const load = useCallback(() => Promise.all([api.home().then(setD, e => setD({ error: e.message })), CALLS_SHOWN && api.calls.home().then(x => setC(x.admin || null), () => setC(null))]), [api])
  useEffect(() => { load() }, [load])
  if (!d) return null
  const is = d.name || d.cfg?.name || 'Athena'
  const save = async (p, to = api.settings) => {
    setBusy(true)
    try { await to(p); await load(); note('Saved') } catch (e) { note.bad(e.message) } finally { setBusy(false); setName(null) }
  }
  return (
    <section className="t23-sec" data-athena-admin><h3>{is}, the team AI</h3>
      {d.error ? <p className="t23-ask" role="alert">{d.error}</p> : <>
        <div className="t23-rule"><span className="tp-grow"><b>On for Team Leaders</b><small>{money(d.spent)} used this month. At the limit chat pauses; check-in buttons keep working.</small></span>
          <Switch on={!!(d.is_on ?? d.on)} onChange={v => !busy && save({ on: v })} label={`${is} on for Team Leaders`} /></div>
        <Field label="Monthly limit"><Select label="Monthly limit" value={d.cap} onChange={cap => save({ cap })} search={false} options={CAPS.some(c => c.value === d.cap) ? CAPS : [{ value: d.cap, label: `${money(d.cap)} a month` }, ...CAPS]} /></Field>
        <Field label="Name"><input className="tp-input" value={name ?? is} maxLength={20} disabled={busy} onChange={e => setName(e.target.value)} onBlur={() => name != null && name.trim() !== is && save({ cfg: { name: name.trim() } })} aria-label="Name" /></Field>
        {CALLS_SHOWN && c && (d.is_on ?? d.on) && <>
          <div className="t23-rule" data-athena-calls-admin><span className="tp-grow"><b>Phone calls to Team Leaders</b><small>{c.number ? `${prettyPhone(c.number)}. Each leader turns calls on for themself: ${c.leaders} on. ${money(c.spent)} used this month. At the limit check-ins go back to writing.` : `Not set up yet: ${is} has no phone number.`}</small></span>
            <Switch on={!!c.on} onChange={v => !busy && save({ on: v }, api.calls.admin)} label="Phone calls to Team Leaders" /></div>
          {c.on && <Field label="Monthly limit for calls"><Select label="Monthly limit for calls" value={c.cap} onChange={cap => save({ cap }, api.calls.admin)} search={false} options={CAPS.some(k => k.value === c.cap) ? CAPS : [{ value: c.cap, label: `${money(c.cap)} a month` }, ...CAPS]} /></Field>}
        </>}
      </>}
    </section>
  )
}
