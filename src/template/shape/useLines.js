import { Calendar, ContactRound, FolderHeart, History, LayoutGrid, PhoneOutgoing, Trophy, UsersRound, Wallet } from 'lucide-react'
import { usePayOn } from '../usePay1243'
import { useTeamTab } from '../useTeamPage'
import { leadCount } from './leadCount'

// P1298 — the left menu: Search, then eight lines, the same for everybody. It never scrolls (the lines sit closer on a low screen). A line with
// nothing behind it for this person isn't here: no Pay without Pay, no Team without a team. What isn't a page of its own is under one of these.
export function useLines(today) {
  const team = useTeamTab(), pay = usePayOn()
  return [
    { k: 'overview', to: '/', icon: LayoutGrid, label: 'Overview' },
    { k: 'leads', to: '/leads', icon: UsersRound, label: 'Leads', count: leadCount(today), dot: today.waiting > 0 ? `${today.waiting} waiting on you` : null },
    { k: 'outreach', to: '/outreach', icon: PhoneOutgoing, label: 'Outreach' },
    { k: 'clients', to: '/clients', icon: FolderHeart, label: 'Clients' },
    { k: 'calendar', to: '/calendar', icon: Calendar, label: 'Calendar' },
    pay && { k: 'pay', to: '/pay', icon: Wallet, label: 'Pay' },
    team.visible && { k: 'team', to: '/team', icon: team.show ? ContactRound : Trophy, label: 'Team' },
    { k: 'activity', to: '/activity', icon: History, label: 'Activity' },
  ].filter(Boolean)
}
