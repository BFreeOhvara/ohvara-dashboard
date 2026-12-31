import { useMemo, useState } from 'react'
import Palette from '../Palette'
import { useAccount } from '../kit'
import { useAgentIndex } from '../useAgentFind'
import { TeamNumbers } from '../AgentFind'
import { usePhone } from '../m/phone'
import { useTeamTab } from '../useTeamPage'
import { usePayOn } from '../usePay1243'
import { CALL, LEAD_TABS, LISTS, TEAM_TABS } from './where'
import { useInAgency } from './useAgency'

// P1293 — search, the same one, knowing where things are now. Pages and actions that joined another one point there; the words people type
// for the old names (outreach, dialer, campaign, activity) still find them.
const GONE = /^(p-leads-|p-texts|p-team|p-clients|a-servicing|a-submit|a-client|s-|p-set-email|a-fresh)/
const say = {
  'a-dialer': { title: 'Start calling', sub: 'Leads', to: CALL, words: 'start dialer dialing call calls two at a time campaign outreach' },
  'p-dialer': { title: 'Calling', sub: 'Leads', to: CALL, suggestTitle: 'Start calling' },
  'a-deals': { title: 'Deals you submitted', sub: 'Clients', act: null, to: '/clients?show=waiting' },
  'p-activity': { title: 'Everything that happened', sub: 'Also at the bottom of Notifications' },
  'a-book': { sub: 'On your calendar' },
}
const NONE = []
const page = (id, title, sub, words, to) => ({ id, kind: 'page', title, sub, words, to })
export default function Find({ onClose, acts, theme }) {
  const account = useAccount(), phone = usePhone(), base = useAgentIndex({ theme, phone: false }), team = useTeamTab(), pay = usePayOn(), inside = useInAgency(), [answers, setAnswers] = useState(NONE)
  const index = useMemo(() => [
    ...base.filter(e => !GONE.test(e.id)).map(e => (say[e.id] ? { ...e, ...say[e.id] } : e)).filter(e => !phone || e.phone !== false || e.act),
    ...LEAD_TABS.slice(1).map(t => page(`n-l-${t.key}`, t.label, `Leads › ${t.label}`, `${t.label} leads replies waiting status`, `/leads?tab=${t.key}`)),
    page('n-lists', 'Your lists', 'Leads', 'outreach lists campaign campaigns text texts upload reactivation old leads', LISTS),
    page('n-clients', 'Clients', null, 'clients policies book customers sold deals in force', '/clients'),
    page('n-c-needs', 'Needs you', 'Clients › Needs you', 'missed payment lapsed old policy cancel attention check', '/clients?show=needs'),
    page('n-c-wait', 'Not in force yet', 'Clients › Not in force yet', 'pending approval approved underwriting stuck requirement', '/clients?show=waiting'),
    page('n-c-force', 'In force', 'Clients › In force', 'active protected working policies', '/clients?show=force'),
    ...(team.show ? TEAM_TABS.map(t => page(`n-t-${t.key}`, t.key === 'agents' ? 'Team' : t.label, `Team › ${t.label}`, 'team agents recruiting recruits leaderboard ranking downline', `/team?tab=${t.key}`)) : team.member ? [page('n-t-board', 'Leaderboard', 'Overview', 'team leaderboard rank ranking wins board', '/team')] : []),
    ...(team.show ? [page('n-t-keep', 'Policies kept', 'Team › Agents', 'retention persistency chargebacks lapsed fell off keeping', '/team?tab=retention')] : []),
    ...(pay ? [page('n-pay-next', 'Next pay', 'Pay › Estimated', 'next friday pay day when do i get paid', '/pay?view=pay')] : []),
    ...(inside ? [
      page('n-carriers', 'Your carriers', null, 'carrier carriers contract contracts contracting appointed appointment sign agent number writing number states licensed can i sell ready', '/carriers'),
      page('n-rates', 'What each carrier pays you', 'Your carriers', 'comp rates commission percent level schedule grid', '/carriers'),
      page('n-calls', 'Your calls today', 'Overview', 'calls taken left live transfers history close rate answered', '/?calls=1'),
      page('n-train', 'Trainings', 'Calendar', 'training class webinar zoom event', '/calendar'),
      page('n-orders', 'Leads you ordered', 'Billing', 'lead orders invoice invoices receipt delivered bought', '/billing'),
    ] : []),
  ], [base, phone, team, pay, inside])
  return <>{team.show && <TeamNumbers onRows={setAnswers} />}<Palette onClose={onClose} acts={acts} index={index} answers={team.show ? answers : NONE} recentKey={`ov-find-recent:new:${account?.id || 'sample'}`} placeholder="Search people, pages, actions" /></>
}
