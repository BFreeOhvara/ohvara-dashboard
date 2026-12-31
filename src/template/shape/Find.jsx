import { useCallback, useMemo, useState } from 'react'
import Palette from '../Palette'
import { useAccount } from '../kit'
import { useSampleClients, useSampleLeads } from '../data'
import { targetOf } from '../../lib/deedstoneCall'
import { useAgentIndex } from '../useAgentFind'
import { TeamNumbers } from '../AgentFind'
import { usePhone } from '../m/phone'
import { useTeamTab } from '../useTeamPage'
import { usePayOn } from '../usePay1243'
import { useCallSheets } from '../useCallSheet1241'
import { CALL, CARRIERS, LEAD_TABS, LISTS, LIVE, TEAM_TABS, TRAINING } from './where'
import { useDeedstoneCall } from '../deedstoneCtx'
import { formatPhone, telOf } from '../phoneMask'
import { useInAgency } from './useAgency'

// P1293 — search, the same one, knowing where things are now. Pages and actions that joined another one point there; the words people type
// for the old names (outreach, dialer, campaign, activity) still find them.
const GONE = /^(p-leads-|p-texts|p-team|p-clients|a-servicing|a-submit|a-client|s-|p-set-email|a-fresh)/
const say = {
  'a-dialer': { title: 'Start calling', sub: 'Outreach', to: CALL, words: 'start dialer dialing call calls two at a time campaign outreach' },
  'p-dialer': { title: 'Calling', sub: 'Outreach', to: CALL, suggestTitle: 'Start calling' },
  'a-deals': { title: 'Deals you submitted', sub: 'Clients', act: null, to: '/clients?show=waiting' },
  'p-activity': { title: 'Activity', sub: 'Everything that happened, a day at a time' },
  'a-book': { sub: 'On your calendar' },
  'a-import': { title: 'Import a list', sub: 'Your own leads, for calls and texts', phone: true },
}
// A phone number typed in Search: call it. Ten digits, or eleven with the 1 in front.
const tenOf = q => { const d = q.replace(/\D/g, ''), t = d.length === 11 && d[0] === '1' ? d.slice(1) : d; return t.length === 10 && /^[\d\s()+.-]+$/.test(q) ? t : null }
const NONE = []
const page = (id, title, sub, words, to) => ({ id, kind: 'page', title, sub, words, to })
export default function Find({ onClose, acts, theme }) {
  const account = useAccount(), phone = usePhone(), base = useAgentIndex({ theme, phone: false }), team = useTeamTab(), pay = usePayOn(), inside = useInAgency(), sheets = useCallSheets().on, [answers, setAnswers] = useState(NONE)
  const index = useMemo(() => [
    ...base.filter(e => !GONE.test(e.id)).map(e => (say[e.id] ? { ...e, ...say[e.id] } : e)).filter(e => !phone || e.phone !== false || e.act),
    ...LEAD_TABS.slice(1).map(t => page(`n-l-${t.key}`, t.label, `Leads › ${t.label}`, `${t.label} leads replies waiting status`, `/leads?tab=${t.key}`)),
    ...(sheets ? [page('n-log', 'Call log', 'Outreach', 'call log sheets call sheet talked to everyone history quick log what is working', '/calls')] : []),
    page('n-live', 'Live transfers', 'Leads', 'live transfer transfers switch on off hours', LIVE),
    page('n-out', 'Outreach', null, 'outreach calls texts call text dialer campaign side by side', LISTS),
    page('n-lists', 'Your lists', 'Outreach', 'outreach lists campaign campaigns text texts upload reactivation old leads', LISTS),
    page('n-clients', 'Clients', null, 'clients policies book customers sold deals in force', '/clients'),
    page('n-c-needs', 'Needs you', 'Clients › Needs you', 'missed payment lapsed old policy cancel attention check', '/clients?show=needs'),
    page('n-c-wait', 'Not in force yet', 'Clients › Not in force yet', 'pending approval approved underwriting stuck requirement', '/clients?show=waiting'),
    page('n-c-force', 'In force', 'Clients › In force', 'active protected working policies', '/clients?show=force'),
    ...(team.show ? TEAM_TABS.map(t => page(`n-t-${t.key}`, t.label, 'Under Team', 'team agents recruiting recruits leaderboard ranking downline', `/team?tab=${t.key}`)) : team.member ? [page('n-t-board', 'Leaderboard', 'Team', 'team leaderboard rank ranking wins board', '/team')] : []),
    ...(team.show ? [page('n-t-keep', 'Policies kept', 'Team, behind the gear', 'retention persistency chargebacks lapsed fell off keeping', '/team?tab=retention')] : []),
    ...(pay ? [page('n-pay-next', 'Next pay days', 'Pay › Mine', 'next friday pay day when do i get paid', '/pay?view=pay')] : []),
    ...(inside ? [
      page('n-carriers', 'Carriers', 'Pay › Carriers', 'carrier carriers contract contracts contracting appointed appointment sign agent number writing number states licensed can i sell ready', CARRIERS),
      page('n-rates', 'What each carrier pays you', 'Pay › Carriers', 'comp rates commission percent level schedule grid', CARRIERS),
      page('n-calls', 'Your calls today', 'Call log', 'calls taken left live transfers history close rate answered', '/calls'),
      page('n-train', 'Trainings', 'Calendar › Trainings', 'training trainings class webinar zoom event', TRAINING),
      page('n-orders', 'Leads you ordered', 'Billing', 'lead orders invoice invoices receipt delivered bought', '/billing'),
    ] : []),
  ], [base, phone, team, pay, inside, sheets])
  const start = useDeedstoneCall(), { data: leads } = useSampleLeads(), { data: clients } = useSampleClients()
  // Somebody they already have is called as that person, so the call lands on them.
  const extra = useCallback(q => {
    const t = tenOf(q), same = p => String(p || '').replace(/\D/g, '').slice(-10) === t
    if (!t) return []
    const l = leads.find(x => same(x.rawPhone || x.phone)), c = !l && clients.find(x => same(x.client_phone)), who = l ? targetOf('lead', l) : c ? targetOf('client', c) : { kind: 'lead', id: `tel-${t}`, name: formatPhone(t), phone: t }
    return [{ id: 'x-call', name: `Call ${who.name}`, sub: l || c ? formatPhone(t) : 'Not one of your leads or clients yet', act: 'dial', who }]
  }, [leads, clients])
  const run = { ...acts, dial: r => (start ? start(r.who, {}) : window.location.assign(telOf(r.who.phone))) }
  return <>{team.show && <TeamNumbers onRows={setAnswers} />}<Palette onClose={onClose} acts={run} extra={extra} index={index} answers={team.show ? answers : NONE} recentKey={`ov-find-recent:new:${account?.id || 'sample'}`} placeholder="A person, a page, or a phone number to call" /></>
}
