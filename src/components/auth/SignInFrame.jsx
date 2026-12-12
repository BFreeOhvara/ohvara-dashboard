import { Check } from 'lucide-react'
import { OhvaraMark } from '../ui/OhvaraMark'
import { SUPPORT_EMAIL } from './authUtils'
import '@fontsource/urbanist/500.css'
import '@fontsource/urbanist/600.css'
import '@fontsource/urbanist/700.css'
import '../../pages/login.css'

// P1151 — the sign-in page's desktop frame (P895: Urbanist, the --sh-* palette, frosted glass, the shell backdrop),
// shared so the invite page (Join) looks exactly like sign-in. Story on the left, the card in the middle with
// "Get the phone app" under it, a sample of the lead flow on the right. Phones use PhoneAuthPage instead.

const SITE = 'https://ohvara.com'

function FlowSample() {
  return (
    <div className="lg-flow" aria-hidden="true">
      <div className="lg-fl-chip">
        <span className="lg-fl-ok"><Check size={13} strokeWidth={3} /></span>
        New lead · called in <b>8 sec</b>
      </div>
      <div className="lg-fl-card lg-fl-live">
        <div className="lg-fl-row">
          <span className="lg-fl-tag lg-fl-tag--live"><i />LIVE CALL</span>
          <span className="lg-fl-time">0:21</span>
        </div>
        <div className="lg-fl-title">Take this call?</div>
        <div className="lg-fl-name">Marcus Bell, 58</div>
        <div className="lg-fl-sub">Homeowner · Tampa, FL · ready now</div>
        <div className="lg-fl-acts"><span className="lg-fl-yes">Yes, ring me</span><span className="lg-fl-no">Not now</span></div>
      </div>
      <div className="lg-fl-card lg-fl-booked">
        <div className="lg-fl-row">
          <span className="lg-fl-tag lg-fl-tag--booked"><i />BOOKED</span>
          <span className="lg-fl-in">in 12 min</span>
        </div>
        <div className="lg-fl-big">3:30 PM</div>
        <div className="lg-fl-name">Linda Okafor</div>
        <div className="lg-fl-sub">Life insurance · Denver, CO</div>
      </div>
    </div>
  )
}

function Foot({ phone = false }) {
  return (
    <div className={phone ? 'lg-foot lg-foot--phone' : 'lg-foot lg-foot--desk'}>
      {!phone && <span>© {new Date().getFullYear()} Ohvara</span>}
      <a href={`${SITE}/privacy`} target="_blank" rel="noreferrer">Privacy</a>
      <a href={`${SITE}/terms`} target="_blank" rel="noreferrer">Terms</a>
      <a href={`mailto:${SUPPORT_EMAIL}`}>{phone ? 'Help' : SUPPORT_EMAIL}</a>
    </div>
  )
}

function AppGlyph() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <rect x="6" y="2" width="12" height="20" rx="3" /><rect x="10" y="18" width="4" height="1.6" rx=".8" fill="var(--lg-getapp-ico)" />
    </svg>
  )
}

export function SignInFrame({ label, story, busy, children }) {
  return (
    <div className="lg-page">
      <div className="lg-bd" aria-hidden="true" />
      <header className="lg-top">
        <span className="lg-brand">
          <OhvaraMark height={36} back="var(--sh-mark-back)" front="var(--sh-mark-front)" />
          <span className="lg-brand-name lg-name-web">Ohvara Portal</span><span className="lg-brand-name lg-name-phone">Ohvara</span>
        </span>
      </header>
      <main className="lg-main">
        <div className="lg-side lg-side--story">{story}</div>
        <div className="lg-mid">
          <section className="lg-card" aria-label={label} aria-busy={busy || undefined}>{children}</section>
          <a href="https://ohvara.com/app" className="lg-getapp">
            <span className="lg-getapp-ico"><AppGlyph /></span>Get the phone app
          </a>
        </div>
        <div className="lg-side lg-side--flow"><FlowSample /></div>
      </main>
      <Foot />
      <Foot phone />
    </div>
  )
}
