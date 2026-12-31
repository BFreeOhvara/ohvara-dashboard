import { useState } from 'react'
import { CircleDollarSign } from 'lucide-react'
import { Drawer, useNote } from './kit'
import { levelLine } from '../lib/pay1243.js'
import PayPage from './Pay1243'
import { thisMonth, usePayTeam } from './usePay1243'
import './payTeam1286.css'

// P1286 — "See pay" on a person's page (the Agents list, for a Team Leader and on Brayden's Our team): their comp level, and the same page Team opens on Pay. It's
// there only for somebody the server lets this person open, so never for another leader and never for somebody who left. ids: their row and their account.
// children: what only Brayden has under it, their whole page behind a reason (PersonPay).
export function SeePay({ ids, name, real, children = null }) {
  const s = usePayTeam(thisMonth(), true, real ? 'real' : 'sample'), note = useNote(), [look, setLook] = useState(null), p = s.data?.people?.find(x => ids.includes(x.id))
  if (!p && !children) return null
  return (
    <section className="t23-sec p86-see" aria-labelledby="p86-pay" data-see-pay={p?.id || ''}><h3 id="p86-pay">Pay</h3>
      {p && <><p className="t23-src">{levelLine(p.level ? p : null, true)}</p>
        <button type="button" className="tp-btn ov-ghost p43-look" onClick={() => setLook({ id: p.id, lead: true, load: s.api.agent })} data-see-pay-open><CircleDollarSign size={15} aria-hidden="true" />See pay</button></>}
      {children}
      <Drawer open={!!look} onClose={() => setLook(null)} title={`${name}’s pay`} sub="Their level, deals and payments">{look && <PayPage phone look={look} onLost={() => { setLook(null); note.bad('You don’t lead the team right now, so this one is closed'); s.reload() }} />}</Drawer>
    </section>
  )
}
