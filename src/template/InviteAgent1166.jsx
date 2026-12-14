// P1166 (Brayden, Dec 12) — "Invite an agent" from the + menu (Team Leaders and agency owners only): the Team page's own
// invite form (Team1120 Invite, P1165), email or text, no copy-a-link. They get the normal invite onto this team
// (send-agent-invite; P1162 pre-fills their sign-up). Desktop: a drawer. Phone: the same form in a bottom sheet.
import { Drawer } from './kit'
import { Invite } from './Team1120'
import { useDataSource } from './data'
import { useTeamTab, SAMPLE_TEAM_API } from './useTeamPage'
import { TEAM } from '../hooks/teamReal'

function useInviteApi() {
  const real = useDataSource() === 'real'
  const tab = useTeamTab()
  return { api: real ? TEAM : SAMPLE_TEAM_API, agency: tab.kind === 'agency' }
}

export function InviteAgentDrawer({ open, onClose }) {
  const { api, agency } = useInviteApi()
  return (
    <Drawer open={open} onClose={onClose} title="Invite an agent" sub="Email or text an invite to join your team">
      <div className="t65-drawer" data-invite-drawer="plus"><Invite api={api} agency={agency} onSent={onClose} /></div>
    </Drawer>
  )
}
