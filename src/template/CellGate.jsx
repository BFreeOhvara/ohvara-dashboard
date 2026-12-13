import { LogOut, ShieldCheck } from 'lucide-react'
import { useAccount } from './kit'
import { useDeedstone } from './data'
import { CellVerify } from './DeedstonePhone'
import { useOptionalAuth } from '../hooks/useAuth'
import './deedstone916.css'

// P1139 (Brayden, Dec 9) — a new agent verifies their cell before using the portal, whichever way they signed up
// (email, either one-tap sign-in, an invite): the gate sits in the agent shell, after sign-in, so every path lands here.
// my_deedstone_phone 'must' says who: accounts made after migration 317 (profiles.cell_gate), never demo (App Review) or
// test accounts. Agents who existed before see only the locked Dialer. A team text invite already verified the phone.
export function CellGate({ children }) {
  const ds = useDeedstone()
  const me = ds.usePhone()
  const account = useAccount()
  const profile = useOptionalAuth()?.profile // P1162: the cell typed on Create account starts filled in
  // Nothing until we know: the portal (and its once-only intro video) must not open first and then vanish behind the gate.
  if (me.loading) return null
  if (!me.must || me.phone) return children
  return (
    <main className="ds-gate" aria-labelledby="ds-gate-h">
      <section className="fx-tile ds-gate-card">
        <ShieldCheck size={28} aria-hidden="true" />
        <h1 id="ds-gate-h">One more step: verify your cell</h1>
        <p className="tp-sub">The Dialer and live transfers ring this phone, so it has to be yours. We’ll text you a 6-digit code.</p>
        <CellVerify me={me} autoFocus initial={profile?.phone || ''} />
        {account?.signOut && (
          <button type="button" className="tp-btn ov-ghost sm ds-gate-out" onClick={() => account.signOut()}><LogOut size={14} aria-hidden="true" />Sign out</button>
        )}
      </section>
    </main>
  )
}
