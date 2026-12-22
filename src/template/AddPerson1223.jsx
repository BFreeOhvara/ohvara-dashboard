import { useState } from 'react'
import { Drawer, Field } from './kit'
import { Select } from './Select'
import { STEPS } from '../lib/tracker1223.js'
import './tracker1223.css'

// P1223, its own file since P1225: a Team Leader types someone in (the Tracker, and Recruiting's "My sign-up link").
export default function AddPerson({ open, busy, onClose, onAdd }) {
  const [v, setV] = useState({ name: '', phone: '', step: 'studying' })
  const [was, setWas] = useState(open)
  if (was !== open) { setWas(open); if (open) setV({ name: '', phone: '', step: 'studying' }) }
  const ok = v.name.trim().length > 1
  return (
    <Drawer open={open} onClose={onClose} title="Add a person" sub="You’ll be the one handling them"
      footer={<button type="button" className="tp-primary fx-accent" disabled={!ok || busy} onClick={() => onAdd({ ...v, name: v.name.trim(), phone: v.phone.trim() || null })}>Add to the Tracker</button>}>
      <div className="t23-p">
        <Field label="Name"><input value={v.name} maxLength={80} autoComplete="off" onChange={e => setV({ ...v, name: e.target.value })} /></Field>
        <Field label="Phone (optional)"><input value={v.phone} inputMode="tel" maxLength={20} autoComplete="off" onChange={e => setV({ ...v, phone: e.target.value })} /></Field>
        <div className="tp-field"><span>Where are they now?</span><Select label="Step" value={v.step} search={false} onChange={step => setV({ ...v, step })} options={STEPS.map(([value, label]) => ({ value, label }))} /></div>
      </div>
    </Drawer>
  )
}
