import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { ChevronRight } from 'lucide-react'
import { useDialerSide } from '../data'
import { useDeedstoneNow } from '../deedstoneCtx'
import { Wave } from './people'
import { CALL } from './where'

// P1298 — while a call is on, a slim strip on top of every page says who it's with and goes back to it. A dialing session goes back to Outreach,
// where the left half is the call; a call to one person goes back to its sheet. On Outreach itself the half is there, so the strip isn't.
const clock = s => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
function useSecs(since) {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => { if (!since) return undefined; const t = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(t) }, [since])
  const s = since ? Math.floor((now - Date.parse(since)) / 1000) : null
  return s != null && s >= 0 && s < 6 * 3600 ? s : null
}
const callWords = d => {
  const s = d?.session, c = d?.call
  if (!s) return null
  if (c?.status === 'connected') return `On a call with ${c.name || 'somebody from your list'}`
  return s.status === 'ringing_agent' ? 'Your phone is ringing. Answer and press 1' : s.status === 'paused' ? 'Calling is paused' : 'Calling your list. Nobody has picked up yet'
}
export default function OnCall({ here }) {
  const { data: d } = useDialerSide().useDialer(), one = useDeedstoneNow(), on = d?.call?.status === 'connected', secs = useSecs(on ? d.call.connected_at : null)
  const wave = <Wave />, go = <span className="nw-on-go">Go back to it<ChevronRight size={16} aria-hidden="true" /></span>
  if (one) return <button type="button" className="nw-oncall" onClick={one.show} data-on-call="one">{wave}<b>{one.talking ? `On a call with ${one.name}` : `Calling ${one.name}`}</b>{go}</button>
  if (!d?.session || here) return null
  return <Link to={CALL} className="nw-oncall" data-on-call={on ? 'talking' : d.session.status}>{wave}<b>{callWords(d)}</b>{secs != null && <span className="tp-num">{clock(secs)}</span>}{go}</Link>
}
