import { useState } from 'react'
import { ShieldPlus } from 'lucide-react'
import { Drawer, Field, Empty, useNote } from '../template/kit'
import { useKeep } from '../template/motion'
import { Dropdown, DField } from './kit'
import { useAdmAgents, useAdmActions, useAdmSource } from './data'


// P1129 — Admin › + › Add a client: one client onto an agent's book, for servicing. The fields the agent's own Add a
// client asks for (P899: name, phone, city, state, carrier, draft day, monthly premium optional, a note); nothing
// else (no policy number, product or face amount). Only agents with Servicing. Real: admin_add_client (migration 305),
// which also books the welcome call. Sample: the sample book.
const BLANK = { first_name: '', last_name: '', phone: '', city: '', state: '', carrier: '', draft_day: '', monthly_premium: '', notes: '' }
const digits = v => String(v || '').replace(/\D/g, '')

export function AddClientDrawer({ open, onClose }) {
  const keep = useKeep(open)
  const { data: agents } = useAdmAgents()
  const { addClient } = useAdmActions()
  const note = useNote()
  const real = useAdmSource() === 'real'
  const [agent, setAgent] = useState(null)
  const [r, setR] = useState(BLANK)
  const [ack, setAck] = useState(false)
  const [busy, setBusy] = useState(false)
  if (!keep) return null
  const pool = agents.filter(a => a.access !== false && a.servicing)
  const to = agent && pool.some(a => a.id === agent) ? agent : pool[0]?.id || null
  const on = k => e => setR({ ...r, [k]: k === 'state' ? e.target.value.toUpperCase().replace(/[^A-Z]/g, '').slice(0, 2) : k === 'draft_day' ? digits(e.target.value).slice(0, 2) : e.target.value })
  const dd = Number(r.draft_day)
  const ph = digits(r.phone).replace(/^1(?=\d{10}$)/, '')
  const ready = to && r.first_name.trim() && r.last_name.trim() && ph.length === 10 && r.city.trim() && /^[A-Z]{2}$/.test(r.state) && r.carrier.trim() && dd >= 1 && dd <= 31 && ack && !busy
  const done = () => { setR(BLANK); setAck(false); onClose() }
  const save = async () => {
    setBusy(true)
    const name = `${r.first_name.trim()} ${r.last_name.trim()}`
    const res = await addClient(to, { ...r, phone: ph, monthly_premium: r.monthly_premium.trim() })
    setBusy(false)
    if (!res) return // real: the failure was already said
    note(real ? `${name} added to ${agents.find(a => a.id === to)?.name}'s book. Welcome call booked` : `${name} added (sample)`)
    done()
  }
  return (
    <Drawer open={open} center onClose={onClose} title="Add a client" sub="A policy an agent already has, onto their book for servicing. The client care team makes the welcome call."
      footer={pool.length > 0 && <><button type="button" className="tp-primary fx-accent" disabled={!ready} onClick={save}><ShieldPlus size={16} />Add the client</button><button type="button" className="tp-btn ov-ghost" onClick={onClose}>Cancel</button></>}>
      {pool.length === 0 ? <Empty title="No agent has Servicing" sub="A client can only go on the book of an agent with Servicing." /> : <>
        <DField label="Agent" hint="Only agents with Servicing"><Dropdown label="Agent" value={to} options={pool.map(a => ({ value: a.id, label: a.name, sub: [a.city, a.state].filter(Boolean).join(', ') }))} onChange={setAgent} /></DField>
        <div className="fx-form-grid">
          <Field label="First name"><input value={r.first_name} onChange={on('first_name')} autoComplete="off" /></Field>
          <Field label="Last name"><input value={r.last_name} onChange={on('last_name')} autoComplete="off" /></Field>
          <Field label="Phone"><input type="tel" inputMode="tel" value={r.phone} onChange={on('phone')} placeholder="(555) 555-0100" /></Field>
          <Field label="City"><input value={r.city} onChange={on('city')} /></Field>
          <Field label="State" hint="Two letters, like TX"><input value={r.state} onChange={on('state')} /></Field>
          <Field label="Carrier"><input value={r.carrier} onChange={on('carrier')} /></Field>
          <Field label="Draft day" hint="The day of the month it drafts, 1 to 31"><input className="tp-num" inputMode="numeric" value={r.draft_day} onChange={on('draft_day')} /></Field>
          <Field label="Monthly premium, optional" hint="e.g. 84.20"><input className="tp-money" inputMode="decimal" value={r.monthly_premium} onChange={on('monthly_premium')} /></Field>
        </div>
        <Field label="Note, optional"><textarea className="fx-ta" rows={2} value={r.notes} onChange={on('notes')} /></Field>
        <label className="tp-check"><input type="checkbox" checked={ack} onChange={e => setAck(e.target.checked)} /><span>This client knows the agent's client care team may call them about their policy.</span></label>
      </>}
    </Drawer>
  )
}
