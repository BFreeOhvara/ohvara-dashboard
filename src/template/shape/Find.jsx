import { useMemo, useState } from 'react'
import Palette from '../Palette'
import { useAccount } from '../kit'
import { useAgentIndex } from '../useAgentFind'
import { TeamNumbers } from '../AgentFind'
import { usePhone } from '../m/phone'
import { useTeamTab } from '../useTeamPage'
import { usePayOn } from '../usePay1243'
import { useCallSheets } from '../useCallSheet1241'
import { CALL, LEAD_TABS, LISTS, LIVE, TEAM_TABS, TRAINING } from './where'
import { useInAgency } from './useAgency'

// P1293 — search, the same one, knowing where things are now. Pages and actions that joined another one point there; the words people type
// for the old names (outreach, dialer, campaign, activity) still find them.
const GONE = /^(p-leads-|p-texts|p-team|p-clients|a-servicing|a-submit|a-client|s-|p-set-email|a-fresh)/
const say = {
  'a-dialer': { title: 'Start calling', sub: 'Leads', to: CALL, words: 'start dialer dialing call calls two at a time campaign outreach' },
  'p-dialer': { title: 'Calling', sub: 'Leads', to: CALL, suggestTitle: 'Start calling' },
  'a-deals': { title: 'Deals you submitted', sub: 'Clients', act: null, to: '/clients?show=waiting' },
  'p-activity': { title: 'Activity', sub: 'Everything that happened, a day at a time' },
  'a-book': { sub: 'On your calendar' },
}
const NONE = []
const page = (id, title, sub, words, to) => ({ id, kind: 'page', title, sub, words, to })
export default function Find({ onClose, acts, theme }) {
  const account = useAccount(), phone = usePhone(), base = useAgentIndex({ theme, phone: false }), team = useTeamTab(), pay = usePayOn(), inside = useInAgency(), sheets = useCallSheets().on, [answers, setAnswers] = useState(NONE)
  const index = useMemo(() => [
    ...base.filter(e => !GONE.test(e.id)).map(e => (say[e.id] ? { ...e, ...say[e.id] } : e)).filter(e => !phone || e.phone !== false || e.act),
    ...LEAD_TABS.slice(1).map(t => page(`n-l-${t.key}`, t.label, `Leads › ${t.label}`, `${t.label} leads replies waiting status`, `/leads?tab=${t.key}`)),
    ...(sheets ? [page('n-log', 'Call log', 'Tools', 'call log sheets call sheet talked to everyone history quick log what is working', '/calls')] : []),
    page('n-live', 'Live transfers', 'Leads', 'live transfer transfers switch on off hours', LIVE),
    page('n-lists', 'Your lists', 'Leads', 'outreach lists campaign campaigns text texts upload reactivation old leads', LISTS),
    page('n-clients', 'Clients', null, 'clients policies book customers sold deals in force', '/clients'),
    page('n-c-needs', 'Needs you', 'Clients › Needs you', 'missed payment lapsed old policy cancel attention check', '/clients?show=needs'),
    page('n-c-wait', 'Not in force yet', 'Clients › Not in force yet', 'pending approval approved underwriting stuck requirement', '/clients?show=waiting'),
    page('n-c-force', 'In force', 'Clients › In force', 'active protected working policies', '/clients?show=force'),
    ...(team.show ? TEAM_TABS.map(t => page(`n-t-${t.key}`, t.key === 'agents' ? 'Team' : t.label, `Team › ${t.label}`, 'team agents recruiting recruits leaderboard ranking downline', `/team?tab=${t.key}`)) : team.member ? [page('n-t-board', 'Leaderboard', 'Team', 'team leaderboard rank ranking wins board', '/team')] : []),
    ...(team.show ? [page('n-t-keep', 'Policies kept', 'Team › Agents', 'retention persistency chargebacks lapsed fell off keeping', '/team?tab=retention')] : []),
    ...(pay ? [page('n-pay-next', 'Next pay', 'Pay › Estimated', 'next friday pay day when do i get paid', '/pay?view=pay')] : []),
    ...(inside ? [
      page('n-carriers', 'Carriers', 'Tools', 'carrier carriers contract contracts contracting appointed appointment sign agent number writing number states licensed can i sell ready', '/carriers'),
      page('n-rates', 'What each carrier pays you', 'Carriers', 'comp rates commission percent level schedule grid', '/carriers'),
      page('n-calls', 'Your calls today', 'Call log', 'calls taken left live transfers history close rate answered', '/calls'),
      page('n-train', 'Training', 'Tools', 'training trainings class webinar zoom event', TRAINING),
      page('n-orders', 'Leads you ordered', 'Billing', 'lead orders invoice invoices receipt delivered bought', '/billing'),
    ] : []),
  ], [base, phone, team, pay, inside, sheets])
  return <>{team.show && <TeamNumbers onRows={setAnswers} />}<Palette onClose={onClose} acts={acts} index={index} answers={team.show ? answers : NONE} recentKey={`ov-find-recent:new:${account?.id || 'sample'}`} placeholder="Search people, pages, actions" /></>
}
