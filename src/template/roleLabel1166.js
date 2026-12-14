// P1166 (Brayden, Dec 12) — the role under the name in the account menu: a Team Leader of our team says "Team Leader",
// an agency owner "Agency owner", everyone else "Agent". `tab` = useTeamTab() ({ show, kind }); show = they lead it.
export const roleLabel = tab => (!tab?.show ? 'Agent' : tab.kind === 'agency' ? 'Agency owner' : 'Team Leader')
// Who gets "Invite an agent" in the + menu: the same people (Team Leaders and agency owners), never a regular agent.
export const canInvite = tab => !!tab?.show
