import { Navigate, useLocation } from 'react-router-dom'

// P1178: the old Dialer address (bookmarks, emails, pushes, notification rows) opens Leads › Dialer, keeping its query.
export function ToDialer({ leads }) {
  const { search } = useLocation()
  const p = new URLSearchParams(search)
  p.set('tab', 'outreach') // P1212: the Dialer is Outreach › Calls
  p.set('show', 'calls')
  return <Navigate to={`${leads}?${p}`} replace />
}
