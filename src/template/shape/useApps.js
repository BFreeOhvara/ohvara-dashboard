import { OPEN, canInvite, canLetIn } from '../../lib/recruit1210.js'
import { callForApp, callWhen, needsTime, nextAction, ownerLine } from '../../lib/recruitCall1211.js'

// P1293 — everybody who applied, with what they're waiting for and on whom.
export const MY = ['accept', 'answer', 'outcome'] // what a leader is waited on for
export function useApps(rec, calls) {
  const d = rec.data, me = calls?.data?.me
  return (d?.apps || []).map(a => {
    const call = calls ? callForApp(calls.data?.calls, a.id) : null, act = call ? nextAction(call, me, calls.now) : 'none', leader = (d.leaders || []).find(l => l.id === a.assigned_to)
    const late = needsTime(a, call), invite = canInvite(a) || canLetIn(a), open = OPEN.has(a.stage)
    const group = !open && a.stage === 'not_fit' ? 'no' : MY.includes(act) || late || invite ? 'needs' : call && act !== 'none' && open ? 'call' : open ? (call && !call.outcome ? 'call' : 'going') : 'done'
    const line = act === 'outcome' ? `You talked ${callWhen(call.at)}` : call && !call.outcome ? `Call ${callWhen(call.at)} · ${ownerLine(call, me)}` : late ? 'No call booked yet' : invite ? (canLetIn(a) ? 'Ready to be let in' : 'Ready for their invite')
      : a.invited ? 'Invite sent' : a.offered ? 'Let in, waiting for their yes' : a.on_team ? 'On the team' : leader ? `${leader.id === d.me ? 'You have' : `${leader.name.split(' ')[0]} has`} them` : 'Nobody has them yet'
    return { ...a, call, act, group, line, leader }
  })
}
export const waitingOn = apps => apps.filter(a => a.group === 'needs').length
