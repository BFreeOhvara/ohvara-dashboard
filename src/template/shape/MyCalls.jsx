import { useEffect, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { EternaCalls } from '../Eterna1237'
import { Drawer } from '../kit'
import { CALLS, READ_AT } from './agency.js'
import { timeLabel } from '../leadLifecycle'

// P1293 — calls taken and left today: one line on Overview. A tap shows today's calls one by one, then the last 14 days (today's own card from the
// Team page). ?calls=1 opens it (Search).
export default function MyCalls() {
  const { search, pathname } = useLocation(), go = useNavigate(), asked = new URLSearchParams(search).get('calls') === '1', [open, setOpen] = useState(asked), [seen, setSeen] = useState(asked)
  if (seen !== asked) { setSeen(asked); if (asked) setOpen(true) }
  useEffect(() => { if (!asked) return; const q = new URLSearchParams(search); q.delete('calls'); go(`${pathname}?${q}`, { replace: true }) }, [asked, search, pathname, go])
  return (
    <li className="nw-row nw-callrow">
      <button type="button" className="nw-cover tp-bare" aria-label="Your calls today" aria-haspopup="dialog" onClick={() => setOpen(true)} data-week="calls" />
      <span className="nw-row-t">Calls today</span><b>{CALLS.taken} taken, {CALLS.left} left</b>
      <Drawer open={open} onClose={() => setOpen(false)} title="Your calls" sub={`Today: ${CALLS.taken} taken, ${CALLS.left} left · updated ${timeLabel(READ_AT)}`}>
        <div className="nw-callbox">
          <ul className="nw-rows" aria-label="Today’s calls">{CALLS.today.map(c => <li key={c.at} className="nw-row"><span className="nw-call-t tp-num">{c.at}</span><span className="nw-row-t">{c.how}</span><small className="tp-num">{c.st} · {c.min} min</small></li>)}</ul>
          <EternaCalls c={CALLS.past} goal={15} at={new Date(Date.parse(`${READ_AT}:00-06:00`)).toISOString()} head="The last 14 days" id="nw-calls14" />
        </div>
      </Drawer>
    </li>
  )
}
