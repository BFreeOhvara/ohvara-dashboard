import { createPortal } from 'react-dom'
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useSampleSettings } from '../data'
import { Drawer, Switch, useNote } from '../kit'
import { hoursWords, transfersToday } from '../hotList1181'
import { useLiveSwitch, backOnWords } from '../liveSwitch'
import { LiveSwitchMenu } from '../LiveToggle'
import { beside } from './beside'
import { useIntoView } from './useIntoView'

// P1298 — live transfers: one switch on top of Leads. The words open the choices ("Off for 1 hour"). /leads?live=1 points at it.
export function LiveSwitch({ named = false }) {
  const sw = useLiveSwitch(), note = useNote(), { data: settings } = useSampleSettings(), [at, setAt] = useState(null), [open, setOpen] = useState(false), box = useIntoView(named)
  const set = async v => { const err = await sw.set(v, null); if (err) note.bad(err); else note(v ? 'Live transfers on. They ring your phone' : 'Live transfers off. We book callers instead') }
  return (
    <div className="nw-named nw-livesw" ref={box} data-live-card data-live={sw.on ? 'on' : 'off'}>
      <button type="button" aria-haspopup="dialog" onClick={e => { setAt(beside(e, 'under')); setOpen(true) }}>Live transfers{!sw.on && sw.offUntil && <small>{backOnWords(sw.offUntil, settings?.timeZone)}</small>}</button>
      <Switch on={sw.on} label="Taking live transfers" onChange={set} />
      {createPortal(<LiveSwitchMenu open={open} onClose={() => setOpen(false)} at={at} />, document.body)}
    </div>
  )
}
// The ones that came in: today's count and the past ones, one tap deeper.
export function PastLive({ leads, past, draw, onClose }) {
  const { data: settings } = useSampleSettings(), today = transfersToday(leads)
  return (
    <Drawer open onClose={onClose} title="Live transfers" sub={today.total > 0 ? `${today.answered} of ${today.total} answered today` : 'None today yet'}>
      {past.length > 0 ? <ul className="nw-rows">{past.map(draw)}</ul> : <p className="nw-quiet">The ones you answered show here.</p>}
      <p className="nw-hint">They ring you {hoursWords(settings?.week) || 'in the hours you pick'}. <Link to="/settings">Change your hours</Link></p>
    </Drawer>
  )
}
