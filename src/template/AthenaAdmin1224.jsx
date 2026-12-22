import { useCallback, useEffect, useState } from 'react'
import { Field, Switch, useNote } from './kit'
import { Select } from './Select'
import { TEAM } from '../hooks/teamReal'
import { SAMPLE_ATHENA } from './athenaSample1224.js'

// P1224 — admins only, in the Tracker's settings: Athena on or off, her monthly limit and her name. Saves as you tap.
const money = c => `$${(Number(c || 0) / 100).toFixed(2)}`
const CAPS = [500, 1000, 2000, 5000, 10000].map(c => ({ value: c, label: `$${c / 100} a month` }))
export default function AthenaAdmin({ real }) {
  const note = useNote()
  const api = real ? TEAM.athena : SAMPLE_ATHENA
  const [d, setD] = useState(null)
  const [busy, setBusy] = useState(false)
  const [name, setName] = useState(null)
  const load = useCallback(() => api.home().then(setD, e => setD({ error: e.message })), [api])
  useEffect(() => { load() }, [load])
  if (!d) return null
  const is = d.name || d.cfg?.name || 'Athena'
  const save = async p => {
    setBusy(true)
    try { await api.settings(p); await load(); note('Saved') } catch (e) { note(e.message) } finally { setBusy(false); setName(null) }
  }
  return (
    <section className="t23-sec" data-athena-admin><h3>{is}, the team AI</h3>
      {d.error ? <p className="t23-ask" role="alert">{d.error}</p> : <>
        <div className="t23-rule"><span className="tp-grow"><b>On for Team Leaders</b><small>{money(d.spent)} used this month. At the limit chat pauses; check-in buttons keep working.</small></span>
          <Switch on={!!(d.is_on ?? d.on)} onChange={v => !busy && save({ on: v })} label={`${is} on for Team Leaders`} /></div>
        <Field label="Monthly limit"><Select label="Monthly limit" value={d.cap} onChange={cap => save({ cap })} search={false} options={CAPS.some(c => c.value === d.cap) ? CAPS : [{ value: d.cap, label: `${money(d.cap)} a month` }, ...CAPS]} /></Field>
        <Field label="Name"><input className="tp-input" value={name ?? is} maxLength={20} disabled={busy} onChange={e => setName(e.target.value)} onBlur={() => name != null && name.trim() !== is && save({ cfg: { name: name.trim() } })} aria-label="Name" /></Field>
      </>}
    </section>
  )
}
