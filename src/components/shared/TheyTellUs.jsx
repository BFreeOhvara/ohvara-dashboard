import { useSignup } from '../../lib/signupStatus'

// P1278 — one line on every window that invites an agent, only while the question is on (app_settings.licensed_ask = 'all'). The sample pages always show it
// and ask nobody.
const LINE = 'They’ll tell us if they’re licensed, and get the right portal.'
export function TheyTellUs({ real = true, className = 'tp-sub' }) {
  return real ? <Asked className={className} /> : <p className={className} data-they-tell-us>{LINE}</p>
}
function Asked({ className }) {
  return useSignup('app')?.askLicensed ? <p className={className} data-they-tell-us>{LINE}</p> : null
}
