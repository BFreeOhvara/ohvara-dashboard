import { Navigate, useSearchParams } from 'react-router-dom'
import { ActivityView } from '../Activity1231'
import { usePhone } from '../m/phone'
import { useTeamTab } from '../useTeamPage'
import { Page } from './ui'

// P1299 — Activity is today's portal's list and filters, one day at a time (oneDay): the day's name on two blue buttons, the list stops at the end of the
// day, and on the right whose it is, how many that day, and each kind in its own color with a number and a bar that also filters (logs.css).
export default function Activity() {
  const phone = usePhone(), scope = useTeamTab().show ? 'leader' : 'agent', [params] = useSearchParams()
  if (params.get('view') === 'results') return <Navigate to="/billing#results" replace />
  return <Page title="Activity" className="nw-act"><ActivityView scope={scope} phone={phone} oneDay /></Page>
}
