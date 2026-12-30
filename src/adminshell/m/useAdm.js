import { useMemo } from 'react'
import { useAdmDay, useAdmThreads, useAdmSource, ownerFor } from '../data'
import { useIsOwner } from '../owner'
import { useAccount } from '../../template/kit'
import { useApp } from '../../template/m/AppKit'
import { useAlone } from '../useAlone1272'
import { useLater, useAdmChats, admChats } from './admStore'

// P986 — what several admin app screens share: the Needs you list (Home's cards and the Home tab's red count), the
// owner signed in (sample: Brayden's side, like the desktop's Billing), and the unread count for Messages.
export function useNeeds() {
  const { data: day } = useAdmDay()
  const later = useLater()
  const { items: alone } = useAlone()
  return useMemo(() => {
    const items = [
      ...(alone.length ? [{ key: 'alone', kind: 'alone', items: alone }] : []), // P1272: clients whose agent is gone. No Later: it goes once they have one
      ...day.requests.map(r => ({ key: `off-${r.id}`, kind: 'dayoff', r })),
      ...day.failed.map(a => ({ key: `fail-${a.id}`, kind: 'failed', a })),
      ...(day.unassigned.length ? [{ key: `un-${day.unassigned.map(l => l.id).join('.')}`, kind: 'unassigned', leads: day.unassigned }] : []),
    ].filter(i => !later.includes(i.key))
    return items
  }, [day, later, alone])
}

// P1099: the owner (profiles.is_owner) on real data; the sample owner on sample data. Null for any other admin.
export function useOwnerMe() {
  const isOwner = useIsOwner()
  const src = useAdmSource()
  return ownerFor(isOwner || src !== 'real')
}

// The name the app shows for the signed-in admin: their own name when they are an owner or on real data; on sample
// (the preview account is a stand-in) the owner the sample speaks for, so Home, You and the tab avatar agree.
export function useAdmName() {
  const account = useAccount()
  const src = useAdmSource()
  const me = useOwnerMe()
  if (src === 'real') return account?.name || ''
  return me?.name || account?.name || ''
}

export function useUnread() {
  const { data: threads } = useAdmThreads()
  const local = useAdmChats()
  return threads.reduce((n, t) => n + (t.unread || 0), 0) + local.reduce((n, t) => n + (t.unread || 0), 0)
}

// Open the chat with one person (an agent or a VA): their line with Ohvara Support if they have one, else a new chat.
export function useMessageTo() {
  const app = useApp()
  const { data: threads } = useAdmThreads()
  return (person, about) => {
    const t = threads.find(x => x.who === person.id)
    if (t) { app.openSub('thread', { t: t.id }); return }
    const id = `adm-to-${person.id}`
    admChats.start(id, person.name, about)
    app.openSub('thread', { t: id })
  }
}
