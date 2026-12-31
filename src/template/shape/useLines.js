import { Calendar, CircleHelp, ContactRound, FolderHeart, History, LayoutGrid, PhoneOutgoing, Settings, Trophy, UsersRound, Wallet } from 'lucide-react'
import { usePayOn } from '../usePay1243'
import { useTeamTab } from '../useTeamPage'
import { leadCount } from './leadCount'

// P1299 — the left menu: Search, then ten lines in three parts (part = the small heading above the first of them), the same for everybody. It never
// scrolls (the lines sit closer on a low screen). A line with nothing behind it for this person isn't here: no Pay without Pay, no Team without a
// team. act = it opens something instead of a page. What isn't a page of its own is under one of these.
export function useLines(today) {
  const team = useTeamTab(), pay = usePayOn()
  return [
    { k: 'overview', to: '/', icon: LayoutGrid, label: 'Overview' },
    { k: 'leads', to: '/leads', icon: UsersRound, label: 'Leads', count: leadCount(today), dot: today.waiting > 0 ? `${today.waiting} waiting on you` : null },
    { k: 'clients', to: '/clients', icon: FolderHeart, label: 'Clients' },
    { k: 'calendar', to: '/calendar', icon: Calendar, label: 'Calendar' },
    pay && { k: 'pay', to: '/pay', icon: Wallet, label: 'Pay' },
    { k: 'outreach', to: '/outreach', icon: PhoneOutgoing, label: 'Outreach', part: 'Tools' },
    team.visible && { k: 'team', to: '/team', icon: team.show ? ContactRound : Trophy, label: 'Team', part: 'Tools' },
    { k: 'activity', to: '/activity', icon: History, label: 'Activity', part: 'Tools' },
    { k: 'settings', to: '/settings', icon: Settings, label: 'Settings', part: 'General' },
    { k: 'help', act: 'help', icon: CircleHelp, label: 'Help', part: 'General' },
  ].filter(Boolean)
}
