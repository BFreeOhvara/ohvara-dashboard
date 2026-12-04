import { useCallback, useRef, useState } from 'react'
import { Phone } from 'lucide-react'
import { Drawer } from './kit'
import { useDeedstone } from './data'
import { telOf } from './phoneMask.js'
import { endWords } from '../lib/deedstoneCall'
import { DeedstoneCallCtx as Ctx, useDeedstoneCall } from './deedstoneCtx'
import './deedstone916.css'
import './team1120.css'
import { TEAM as team } from '../hooks/teamReal'
import { teamStep, canDial, telLink, shownPhone } from '../lib/team1120'
import { useDataSource } from './data'

// P1120: team agents call through their own Kinward number (call-through): Call records the client for about a
// minute and opens the phone app dialing that number; Twilio knows the agent's cell and connects the client in a
// conference the Team Leader can drop in on. On a desktop the sheet shows the number to dial instead.
const TEAM_AT = { dial_wait: 0, calling_client: 1, live: 2 }
const NOT_TEAM = ['not_team', 'routing_off', 'no_team_number']

// P916 → P1126 (Brayden, Dec 3): agents don't connect a calling number any more. A team agent calls through their own
// Kinward number (P1120 above); everyone else calls the client from their own phone: on a phone Call opens the dialer,
// on a computer the sheet shows the number with a Call link. No bridge, no "connect your phone" step.

export function DeedstoneCallProvider({ children }) {
  const ds = useDeedstone()
  const [cur, setCur] = useState(null)   // { target, id, err, starting, open, team?, dial? }
  const row = ds.useCall(cur?.id ?? null)
  const real = useDataSource() === 'real'
  const teamReady = useRef({ at: 0, ready: false })

  const start = useCallback(async target => {
    if (!target) return
    setCur({ target, id: null, err: null, starting: true, open: true })
    // P1120: is this agent on a team with their own number and a confirmed phone? (checked at most every 5 minutes)
    if (real && Date.now() - teamReady.current.at > 300000) {
      try { const l = await team.line(); teamReady.current = { at: Date.now(), ready: !!l?.ready } } catch { teamReady.current = { at: Date.now(), ready: false } }
    }
    if (real && teamReady.current.ready) {
      try {
        const r = await team.call(target)
        setCur(c => (c && c.target === target ? { ...c, id: r.call_id, starting: false, team: true, dial: r.dial } : c))
        if (canDial()) window.location.href = telLink(r.dial)
        return
      } catch (e) {
        if (!NOT_TEAM.includes(e.code)) {
          setCur(c => (c && c.target === target ? { ...c, starting: false, err: { code: e.code || 'error', message: e.message, next_at: null } } : c))
          return
        }
        teamReady.current = { at: Date.now(), ready: false }   // not routed after all: the usual Call
      }
    }
    setCur(c => (c && c.target === target ? { ...c, starting: false, own: true, open: !(canDial() && target.phone) } : c))
    if (canDial() && target.phone) window.location.href = telOf(target.phone)
  }, [real])

  const close = useCallback(() => setCur(c => (c ? { ...c, open: false } : c)), [])
  const t = cur?.target
  const ended = row?.status === 'ended'
  let title = ''
  let sub = ''
  let body = null
  let footer = null
  if (cur?.err) {
    title = 'Can’t call now'
    sub = cur.err.message?.replace(/^Can't call now: /, '') || 'Try again in a moment.'
    footer = t?.phone ? <a href={telOf(t.phone)} className="tp-primary fx-accent ds-tel" onClick={close}><Phone size={16} aria-hidden="true" />Call from my phone</a> : null
  } else if (cur?.team) {
    const st = ended ? { title: 'Call ended', sub: endWords(row.end_reason, t?.name) } : teamStep(row?.status || 'dial_wait', t?.name)
    title = st.title
    sub = st.sub
    const at = ended ? 3 : TEAM_AT[row?.status] ?? 0
    body = (
      <>
        {!ended && at === 0 && !canDial() && <p className="ds-note">From your phone, call <b className="tm-dial">{shownPhone(cur.dial)}</b> in the next minute. We know it’s you and connect {t?.name?.split(' ')[0] || 'them'}.</p>}
        <ol className="ds-steps" aria-label="Call progress">
          {['Your phone', t?.name?.split(' ')[0] || 'Them', 'Talking'].map((label, i) => <li key={label} className={i < at ? 'is-done' : i === at ? 'is-now' : ''}><i aria-hidden="true">{i + 1}</i>{label}</li>)}
        </ol>
        <p className="ds-hint">Calls on your team line may be coached by your Team Leader.</p>
      </>
    )
    footer = !ended && at === 0 && canDial()
      ? <><a href={telLink(cur.dial)} className="tp-primary fx-accent ds-tel"><Phone size={16} aria-hidden="true" />Dial again</a><button type="button" className="tp-btn ov-ghost" onClick={close}>Close</button></>
      : <button type="button" className="tp-btn ov-ghost" onClick={close}>{ended ? 'Done' : 'Close'}</button>
  } else if (cur?.own) {
    // P1126: no team line → their own phone. On a phone the dialer is already open; on a computer, dial it from there.
    const first = t?.name?.split(' ')[0] || 'them'
    title = `Call ${first}`
    sub = canDial() ? 'Your phone app is open with their number.' : 'Call from your own phone.'
    body = t?.phone ? <p className="ds-note"><b className="tm-dial">{shownPhone(t.phone)}</b></p> : null
    footer = <>{t?.phone && <a href={telOf(t.phone)} className="tp-primary fx-accent ds-tel"><Phone size={16} aria-hidden="true" />{canDial() ? 'Dial again' : 'Call'}</a>}<button type="button" className="tp-btn ov-ghost" onClick={close}>Close</button></>
  }
  return (
    <Ctx.Provider value={start}>
      {children}
      <Drawer open={!!cur?.open} onClose={close} center title={title} sub={sub} footer={footer}>
        {body}
        {cur?.team && !cur?.err && <p className="ds-brand"><Phone size={13} aria-hidden="true" />They see <b>Kinward Protection</b></p>}
      </Drawer>
    </Ctx.Provider>
  )
}

// A Call button that goes through Kinward (falls back to tap-to-call outside the agent shell).
export function DeedstoneCallButton({ target, className, children, label, onCall, stop = false }) {
  const start = useDeedstoneCall()
  if (!target?.phone) return null
  if (!start) {
    return <a href={telOf(target.phone)} className={className} aria-label={label} onClick={e => { if (stop) e.stopPropagation(); onCall?.() }}>{children}</a>
  }
  return (
    <button type="button" className={className} aria-label={label} onClick={e => { if (stop) e.stopPropagation(); onCall?.(); start(target) }}>
      {children}
    </button>
  )
}
