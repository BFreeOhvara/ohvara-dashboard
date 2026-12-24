import { useState } from 'react'
import { Drawer, Field } from './kit'
import { Select } from './Select'
import { STEPS } from '../lib/tracker1223.js'
import './tracker1223.css'

// P1223, its own file since P1225: a Team Leader types someone in (Add on the Team page).
export default function AddPerson({ open, busy, onClose, onAdd, portal = false }) {
  const [v, setV] = useState({ name: '', phone: '', step: 'studying', email: '' })
  const [was, setWas] = useState(open)
  if (was !== open) { setWas(open); if (open) setV({ name: '', phone: '', step: 'studying', email: '' }) }
  const mail = portal && v.step !== 'selling' ? v.email.trim() : '' // P1246: add them and send their portal in one tap
  const ok = v.name.trim().length > 1 && (!mail || /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(mail))
  return (
    <Drawer open={open} onClose={onClose} title="Add a person" sub="You’ll be the one handling them"
      footer={<button type="button" className="tp-primary fx-accent" disabled={!ok || busy} onClick={() => onAdd({ name: v.name.trim(), phone: v.phone.trim() || null, step: v.step }, mail)}>{mail ? 'Add and send their portal' : 'Add to the list'}</button>}>
      <div className="t23-p">
        <Field label="Name"><input value={v.name} maxLength={80} autoComplete="off" onChange={e => setV({ ...v, name: e.target.value })} /></Field>
        <Field label="Phone (optional)"><input value={v.phone} inputMode="tel" maxLength={20} autoComplete="off" onChange={e => setV({ ...v, phone: e.target.value })} /></Field>
        <div className="tp-field"><span>Where are they now?</span><Select label="Step" value={v.step} search={false} onChange={step => setV({ ...v, step })} options={STEPS.map(([value, label]) => ({ value, label }))} /></div>
        {portal && v.step !== 'selling' && <Field label="Email (optional)" hint="We send their portal there. Leave it blank to do it later."><input value={v.email} type="email" maxLength={254} autoComplete="off" onChange={e => setV({ ...v, email: e.target.value })} data-add-email /></Field>}
      </div>
    </Drawer>
  )
}
