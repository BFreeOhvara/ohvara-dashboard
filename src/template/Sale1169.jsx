// P1169 (Brayden, Dec 13) — the annual premium (AP) on every sale. Saint Imperial agents post every deal in their
// Discord; this gives the portal the same number. Asked in the Sold step itself (required, dollars), with the carrier
// and product optional; editable later from the lead (and from a client submitted without a lead). The Team page's
// numbers (header, Agents table, leaderboard) add these up. A sale with no AP (older ones) counts as $0 and shows a
// small "Add AP" nudge here.
import { useState } from 'react'
import { BadgeDollarSign, Pencil } from 'lucide-react'
import { Drawer, Field, useNote } from './kit'
import { Select } from './Select'
import { CarrierSelect } from './CarrierSelect'
import { useSampleActions } from './data'
import { apWords, blankSale, saleOf, PRODUCT_CHOICES } from './saleAp1169.js'
import './sale1169.css'

// The three fields. sale = { ap: '' (typed text), carrier, product }.
export function SaleFields({ sale, onChange, bad = false, autoFocus = false }) {
  const set = k => v => onChange({ ...sale, [k]: v })
  return (
    <div className="sl-fields" data-sale-fields>
      <Field label="Annual premium (AP)" hint="The yearly premium, in dollars. Your Team Leader's numbers add these up.">
        <span className={`sl-ap${bad ? ' tp-danger' : ''}`}>
          <i aria-hidden="true">$</i>
          <input value={sale.ap} onChange={e => set('ap')(e.target.value)} inputMode="decimal" placeholder="1,800" aria-required="true" aria-invalid={bad || undefined} autoFocus={autoFocus} data-ap-input />
        </span>
      </Field>
      <div className="sl-two">
        <Field label="Carrier, optional"><CarrierSelect value={sale.carrier || ''} onChange={set('carrier')} by="agent" /></Field>
        <Field label="Product, optional"><Select label="Product" placeholder="Pick a product" value={sale.product || ''} onChange={set('product')} options={PRODUCT_CHOICES} /></Field>
      </div>
    </div>
  )
}

// The lead's sale line: "AP $1,800 · Mutual of Omaha · Term life" + Edit, or the Add AP nudge.
export function SaleLine({ lead, client = null, compact = false }) {
  const [open, setOpen] = useState(false)
  const s = (client || lead)?.sale || null
  if (!lead && !client) return null
  return (
    <>
      {s?.ap
        ? <p className={`sl-line${compact ? ' is-compact' : ''}`} data-sale-line><BadgeDollarSign size={15} aria-hidden="true" /><span className="tp-grow"><b className="tp-money">{apWords(s.ap)}</b> AP{[s.carrier, s.product].filter(Boolean).map(x => ` · ${x}`).join('')}</span>
          <button type="button" className="fx-pillbtn" onClick={() => setOpen(true)} data-sale-edit><Pencil size={12} aria-hidden="true" />Edit</button></p>
        : <p className={`sl-line is-nudge${compact ? ' is-compact' : ''}`} data-ap-nudge><BadgeDollarSign size={15} aria-hidden="true" /><span className="tp-grow">No AP yet, so this sale counts as $0.</span>
          <button type="button" className="fx-pillbtn" onClick={() => setOpen(true)} data-sale-add>Add AP</button></p>}
      <SaleDrawer open={open} lead={lead} client={client} onClose={() => setOpen(false)} />
    </>
  )
}

// Edit (or add) the AP of a sale that's already marked Sold.
export function SaleDrawer({ open, lead, client = null, onClose }) {
  const { setSale, setClientSale } = useSampleActions()
  const note = useNote()
  const cur = (client || lead)?.sale || null
  const [s, setS] = useState(() => blankSale(cur))
  const [tried, setTried] = useState(false)
  const [seen, setSeen] = useState(open)
  if (open !== seen) { setSeen(open); if (open) { setS(blankSale(cur)); setTried(false) } }
  const name = client ? client.name : lead ? `${lead.first_name} ${lead.last_name}` : ''
  const save = async () => {
    const v = saleOf(s)
    setTried(true)
    if (!v) return
    const ok = client ? await setClientSale?.(client.id, v) : await setSale?.(lead.id, v)
    if (ok === false) return
    note(`AP saved: ${apWords(v.ap)}`)
    onClose()
  }
  return (
    <Drawer open={open} center onClose={onClose} title={cur?.ap ? 'Edit the sale' : 'Add the AP'} sub={name}
      footer={<><button type="button" className="tp-primary fx-accent" onClick={save} data-sale-save>Save</button><button type="button" className="tp-btn ov-ghost" onClick={onClose}>Cancel</button></>}>
      <SaleFields sale={s} onChange={setS} bad={tried && !saleOf(s)} autoFocus />
      {tried && !saleOf(s) && <p className="tp-sub sl-err" role="alert">Add the annual premium in dollars, like 1,800.</p>}
    </Drawer>
  )
}
