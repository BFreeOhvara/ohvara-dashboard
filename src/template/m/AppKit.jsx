import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Link } from 'react-router-dom'
import { ChevronRight, ChevronLeft, Phone, LogOut } from 'lucide-react'
import { useSampleActions, useSampleAppointments, useSampleSettings } from '../data'
import { useNote, useAccount } from '../kit'
import { avatarHue, isSupportPerson } from '../avatarHue'
import { Owl35 } from '../Athena1235'
import { SupportAvatar } from '../../components/ui/SupportAvatar'
import { useExit, still } from '../motion'
import { resultsFor, followUpPick } from '../agentView'
import { whenLabel, clockNow } from '../leadLifecycle'
import { OutcomeDrawer, OutcomePrompt } from '../LeadOutcome'
import { DeedstoneCallButton } from '../DeedstoneCall'
import { telOf } from '../phoneMask'
import { initialsOf } from './appModel'
import { useSheetDrag } from './useBackSwipe'

// P967 — the pieces every screen of the phone app shares. The frame (MobileFrame) provides the app's navigation
// through AppCtx: open a page or a small sub-screen over the current tab, go back, switch tabs.
export const AppCtx = createContext(null)
export const useApp = () => useContext(AppCtx)

// A sub-screen (P974): nothing is pinned at the top. A short row (buttons on the left or right, if any), the title and
// its line all sit IN the page and scroll away with it; the page runs up behind the status bar with no strip, no blur.
// P982: a plain back arrow sits top-left (Notifications passes `close` for its label); swipe back works too. `big` is the large title (32 px);
// otherwise 26 px. `bare` drops the title block (the client screen's hero carries the name).
// P982 — the back arrow is back (tap OR swipe): a plain chevron, no circle, top-left of the title row, inside the
// scroller so it scrolls away with the title. `pin` (a chat): the arrow + name stay at the top on a soft fade instead.
export function BackArrow({ label = 'Back', className = '', pointRight = false }) {
  const app = useApp()
  const Chev = pointRight ? ChevronRight : ChevronLeft
  return (
    <button type="button" className={`ma-back ma-press ${className}`} aria-label={label} onClick={app.back} data-point={pointRight ? 'right' : 'left'}>
      <Chev size={30} strokeWidth={2.3} aria-hidden="true" />
    </button>
  )
}
// P986: `arrowRight` (Notifications, which slide in from the LEFT): the close arrow sits top-RIGHT.
// P989: and points RIGHT, the mirror of the left-pointing back arrow on Search and every other sub-screen.
export function SubPage({ title, line, foot, children, className = '', right, close, big = false, left, bare = false, pin = false, arrowRight = false }) {
  return (
    <div className={`ma-subpage${big ? ' is-big' : ''}${pin ? ' is-pin' : ''} ${className}`}>
      <div className="ma-scroll ma-sub-scroll" data-ma-scroll>
        <div className="ma-sub-b">
          {!pin && (
            <div className="ma-sub-h">
              {!arrowRight && <BackArrow label={close || 'Back'} />}
              {left}
              {(right || foot) && <span className="ma-sub-r">{right}{foot && <Owl35 className="a35-sub" size={24} />}</span>}
              {arrowRight && <span className="ma-sub-r"><BackArrow label={close || 'Back'} className="is-right" pointRight /></span>}
            </div>
          )}
          {!bare && !pin && <div className="ma-bigt"><h1>{title}</h1>{line && <small>{line}</small>}</div>}
          {children}
        </div>
      </div>
      {pin && (
        <div className="ma-pinh">
          <BackArrow label={close || 'Back'} />
          <span className="ma-grow ma-pinh-t"><b>{title}</b>{line && <small>{line}</small>}</span>
          <span className="ma-sub-r">{right}<Owl35 className="a35-sub" size={24} /></span>
        </div>
      )}
      {foot && <div className="ma-foot">{foot}</div>}
    </div>
  )
}

// The mockup's switch: 52 x 32, white knob, the track fills in blue (or the colour given).
export function Toggle({ on, label, onChange, small = false, tone, disabled }) {
  return (
    <button type="button" role="switch" aria-checked={!!on} aria-label={label} disabled={disabled}
      className={`ma-switch${small ? ' is-sm' : ''}${on ? ' is-on' : ''}${tone ? ` is-${tone}` : ''}`} onClick={() => onChange(!on)}>
      <span aria-hidden="true" />
    </button>
  )
}

// Initials in a circle, or the agent's photo when they've added one (P974).
// P1001: `person` (an agent, VA or admin) = that person's one colour, the same as on the desktop (avatarHue, by user id
// when known), never a role or status tone. Ohvara Support is always the logo.
export const Ini = ({ name, tone, size = 46, className = '', photo, person = false, id = null }) => {
  if (!photo && isSupportPerson(name)) return <SupportAvatar className={`ma-ini ${className}`} style={{ '--s': `${size}px` }} />
  const look = person ? ` av-${avatarHue(name, id)}` : tone ? ` is-${tone}` : ''
  return <span className={`ma-ini${look}${photo ? ' has-photo' : ''} ${className}`} style={{ '--s': `${size}px` }} aria-hidden="true">{photo ? <img src={photo} alt="" /> : initialsOf(name)}</span>
}

// A row in a glass list: something on the left, a title and a line, a chevron. A link, a button or plain.
export function Row({ to, onClick, lead, title, sub, right, chev = true, className = '', state, label }) {
  const inner = <>{lead}<span className="ma-grow"><b>{title}</b>{sub && <small>{sub}</small>}</span>{right}{chev && <ChevronRight size={18} className="ma-chev" aria-hidden="true" />}</>
  const cls = `ma-row ${className}`
  if (to) return <Link to={to} state={state} className={cls} aria-label={label}>{inner}</Link>
  if (onClick) return <button type="button" className={cls} onClick={onClick} aria-label={label}>{inner}</button>
  return <div className={cls}>{inner}</div>
}

// Call: through Kinward when we know who (lib/deedstoneCall targetOf), else plain tap-to-call.
export function CallButton({ phone, to, label = 'Call', className = 'ma-btn is-solid', children }) {
  if (!phone && !to?.phone) return null
  const inner = children || <><Phone size={18} aria-hidden="true" />{label}</>
  if (to) return <DeedstoneCallButton target={{ ...to, phone: to.phone || phone }} className={`${className} ma-press`} label={label} stop>{inner}</DeedstoneCallButton>
  return <a href={telOf(phone)} className={`${className} ma-press`} aria-label={label} onClick={e => e.stopPropagation()}>{inner}</a>
}

function useEsc(open, onClose) {
  useEffect(() => {
    if (!open) return undefined
    const onKey = e => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open, onClose])
}

// A sheet that slides up from the bottom over a dimmed page (the result sheet, a calendar day). P972: pull it down
// by the handle or the body (when scrolled to its top) to close it; it springs back if the pull is short.
export function BottomSheet({ open, onClose, label, children, tall = false, className = '' }) {
  const [shown, leaving] = useExit(open)
  const sheet = useRef(null)
  const scrim = useRef(null)
  useEsc(open, onClose)
  useSheetDrag({ sheetRef: sheet, scrimRef: scrim, onClose, on: shown && !leaving })
  if (!shown) return null
  return createPortal(
    <div className={`tp fx ma-layer${leaving ? ' is-leaving' : ''}${className ? ` ${className}` : ''}`} role="presentation">
      <button type="button" className="ma-scrim" aria-label="Close" onClick={onClose} ref={scrim} />
      <section className={`ma-sheet${tall ? ' is-tall' : ''}`} role="dialog" aria-modal="true" aria-label={label} ref={sheet}>
        <i className="ma-grab" aria-hidden="true" />
        {children}
      </section>
    </div>,
    document.body,
  )
}

// ── How did it go? ────────────────────────────────────────────────────────────────────────────────────────────
// One tap per result (P967): Sold, Not sold, No show and Follow up move the lead at once and say so in a toast.
// Follow up books the system's pick (the lead's best window, 30 minutes clear, agentView followUpPick); "Pick a day"
// opens the full picker. No show keeps its 10-second Undo (the frame shows it). Sold asks about servicing next.
export function useMark() {
  const { moveLead, markNoShow } = useSampleActions()
  const { data: appts } = useSampleAppointments()
  const { data: settings } = useSampleSettings()
  const note = useNote()
  const app = useApp()
  return useCallback((lead, k) => {
    const first = lead.first_name
    if (!resultsFor(lead).includes(k)) return false
    if (k === 'no_show') { markNoShow(lead.id); app.undoFor(lead.id); return true }
    if (k === 'booked') { moveLead(lead.id, 'booked'); note(`${first} is back on Booked`); return true }
    if (k === 'not_interested') { moveLead(lead.id, 'not_interested', { niAt: clockNow() }); note(`${first} marked not sold`); return true }
    // P1169: Sold asks for the AP first (the sold sheet), then marks it.
    if (k === 'sold') { app.soldFor(lead); return true }
    if (k === 'follow_up') {
      const slot = followUpPick(lead, { appts, settings })
      if (!slot || slot.free === false) { app.pickFollow(lead); return true }
      moveLead(lead.id, 'follow_up', { follow: whenLabel(slot.at), followAt: slot.at, followAuto: !slot.picked, slotIso: slot.iso })
      note(`Follow up on your calendar: ${whenLabel(slot.at)}`)
      return true
    }
    return false
  }, [moveLead, markNoShow, appts, settings, note, app])
}

// P1215: the shared result pop-up (LeadOutcome OutcomePrompt): the big result cards, a tap slides over to that result's
// details (Sold's AP, Follow up's day, No show's rebook text, Not interested's reason), a full-height sheet on the phone.
// start: open on that result's step (Sold from a one-tap ribbon). A no-show keeps its 10-second Undo (the frame shows it).
export function ResultSheet({ lead, start = null, onClose }) {
  const app = useApp()
  return <OutcomePrompt key={lead ? `${lead.id}-${start || ''}` : 'none'} lead={lead} start={start} onClose={onClose} onSaved={k => { if (k === 'no_show' && lead) app.undoFor(lead.id) }} />
}

// Follow up at a time the agent picks: the portal's own picker (days, times, the reminder texts).
export const FollowPicker = ({ lead, onClose }) => <OutcomeDrawer lead={lead} kind={lead ? 'follow_up' : null} onClose={onClose} />

// Staggered rise: each child section gets the next delay (the mockup's .rise, .03 s apart).
export const rise = i => ({ animationDelay: `${0.03 + i * 0.035}s` })

// Pointer helper: true while a finger moved enough to be a swipe, so the click that ends it is dropped.
export function useDragGuard() {
  const moved = useRef(false)
  const start = useRef(null)
  const onPointerDown = e => { start.current = [e.clientX, e.clientY]; moved.current = false }
  const onPointerMove = e => { if (start.current && Math.abs(e.clientX - start.current[0]) > 10) moved.current = true }
  const onClickCapture = e => { if (moved.current) { e.preventDefault(); e.stopPropagation(); moved.current = false } }
  return { onPointerDown, onPointerMove, onClickCapture }
}

// Reduced motion: no slide, no stagger (the CSS reads .is-still on the frame too).
export const useStill = () => { const [s] = useState(() => still()); return s }

// P977 — Sign out as its own button under the Account / Me list (agent and VA), not a row inside it.
export function SignOutButton() {
  const account = useAccount()
  const note = useNote()
  return (
    <button type="button" className="ma-signout ma-press ma-rise" style={rise(3)} onClick={() => (account?.live ? account.signOut() : note('Sign out works once you sign in for real'))}>
      <LogOut size={17} aria-hidden="true" />Sign out
    </button>
  )
}
