import { useState } from 'react'
import { ChevronRight } from 'lucide-react'
import { Drawer } from '../kit'
import { MyRetention } from '../Retention1270'
import { useRetention, useRetentionOn } from '../useRetention1270'
import { retentionView } from '../../lib/retention1270.js'

// P1293 — how well their own policies hold up: one line under their clients, with the rest behind it (today's card from the Team page).
export default function Kept() {
  const on = useRetentionOn().data === 'own', { data: d } = useRetention({ mine: true, on }), [open, setOpen] = useState(false), p = on && d ? retentionView(d).rows[0] : null
  if (!p || p.pct.d30.kind !== 'pct') return null
  return (
    <div className="nw-row nw-kept">
      <button type="button" className="nw-cover tp-bare" aria-label="How well your policies hold up" aria-haspopup="dialog" onClick={() => setOpen(true)} data-kept />
      <span className="nw-row-t">Your policies still active after 30 days</span><b className="tp-num">{p.pct.d30.text}</b><ChevronRight size={17} className="nw-go-i" aria-hidden="true" />
      <Drawer open={open} onClose={() => setOpen(false)} title="How well your policies hold up" sub="Only you and your leaders see this"><div className="nw-keptbox"><MyRetention /></div></Drawer>
    </div>
  )
}
