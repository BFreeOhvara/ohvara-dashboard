import { Navigate, useSearchParams } from 'react-router-dom'
import { paths } from '../paths'
import { useTeamTab } from '../useTeamPage'
import { ActivityView } from '../Activity1231'

// P1231: the list itself is Activity1231.jsx. A Team Leader sees their team's, everyone else their own.
// Results moved to Billing; the old ?view=results address goes there.
export default function Activity() {
  const [params] = useSearchParams()
  const team = useTeamTab()
  if (params.get('view') === 'results') return <Navigate to={`${paths.billing()}#results`} replace />
  return <ActivityView scope={team.show ? 'leader' : 'agent'} />
}
