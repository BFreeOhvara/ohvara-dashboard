import { Link } from 'react-router-dom'
import { AlertTriangle } from 'lucide-react'
import { usePortal } from '../../hooks/usePortalAccess'
import { formatBillingDate } from '../../lib/billing'
import { isNativeApp } from '../../lib/native'
import { AddServicingCard } from '../agent/AddServicingCard'

// Prompt 673 — wraps every page's content on the shared old-layout pages.
// P1114 / P1153: no agent is ever locked out (the old weekly-subscription lock screen is gone).
// Without paid servicing an agent sees AddServicingCard on Book, Submit and Clients.
// A failed renewal of something they bought shows the banner while the grace lasts.
// The rules: lib/portalAccess.js.
export function BillingGate({ children }) {
  const { profile, grace, view } = usePortal()

  if (view === 'loading') return null
  if (view === 'servicing') return <AddServicingCard />

  return (
    <>
      {grace && (
        <div className="ov-grace-banner" style={{
          display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap', marginBottom: 20,
          padding: '12px 16px', borderRadius: 12,
          background: 'var(--warning-dim)', border: '1px solid var(--warning-bd)',
        }}>
          <AlertTriangle size={16} style={{ color: 'var(--warning)', flexShrink: 0 }} />
          <span style={{ flex: 1, minWidth: 200, fontSize: 13.5, color: 'var(--text-primary)' }}>
            Your last payment didn't go through. {isNativeApp() ? 'Update your card on the Ohvara website' : 'Update your card'} by{' '}
            <b>{formatBillingDate(profile.billing_grace_until)}</b> to keep your access.
          </span>
          {!isNativeApp() && <Link to="/agent/billing" style={{ fontSize: 13.5, fontWeight: 600, color: 'var(--warning)' }}>Fix payment</Link>}
        </div>
      )}
      {children}
    </>
  )
}
