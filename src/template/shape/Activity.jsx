import { Navigate, useSearchParams } from 'react-router-dom'
import { ActivityView } from '../Activity1231'
import { usePhone } from '../m/phone'
import { useTeamTab } from '../useTeamPage'
import { Page } from './ui'

// P1298 — Activity is today's portal's, the way Brayden likes it: the list with its days on the left, and on the right whose it is, how many, and each
// kind with a number and a bar that also filters. Only the colors are the new look's (logs.css).
export default function Activity() {
  const phone = usePhone(), scope = useTeamTab().show ? 'leader' : 'agent', [params] = useSearchParams()
  if (params.get('view') === 'results') return <Navigate to="/billing#results" replace />
  return <Page title="Activity" className="nw-act"><ActivityView scope={scope} phone={phone} /></Page>
}
