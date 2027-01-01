import { useCallback, useMemo, useSyncExternalStore } from 'react'
import { useOptionalAuth } from './authContext'
import { resolveMode, canPreviewReal, readView, subscribeView } from '../lib/dataMode'
import { useNotificationFeed, useMarkRead, useNotificationList, useSetNotificationMute } from './useNotifications'
import { sampleRows, sampleSettings, toItem } from '../lib/notifications'
import { IDEA_NOTES } from '../lib/ideas1238'
import { sceneName } from '../template/athenaScenes1235'
import { isTrackerNote } from '../lib/trackerNotes1233.js'

// P1023 — the bell for every role and every frame: real rows from the notifications table (written only by notify())
// or, for sample accounts, one of each type on the role's list. Badge and panel share this, so opening one clears both.
// Returns { items, unread, markRead(ids|null), loading }.

// Sample accounts: which sample rows have been opened, kept for the tab's life (shared by badge and panel).
let sampleRead = new Set()
const listeners = new Set()
const subscribe = fn => { listeners.add(fn); return () => listeners.delete(fn) }
const snapshot = () => sampleRead
function readSample(ids) {
  sampleRead = new Set(sampleRead)
  ids.forEach(id => sampleRead.add(id))
  listeners.forEach(fn => fn())
}

// Real or sample, like useDataMode, but safe outside the app's AuthProvider (the /template preview has none: sample).
function useRealMode() {
  const auth = useOptionalAuth()
  const view = useSyncExternalStore(subscribeView, readView, () => null)
  const profile = auth?.profile
  const real = !!auth && resolveMode({ profile, view: canPreviewReal(profile) ? view : null }) === 'real'
  return { profile, real }
}

// P1242: the sample bell has the team's announcement only when the sample account is on a team.
const onSampleTeam = () => /[?&](teammember|agency)=/.test(globalThis.location?.search || '')
const forSample = lead => r => (r.type === 'team_news' ? onSampleTeam() : lead || !(isTrackerNote(r.type) || r.type === 'leader_turn'))

// P1238: the pictures' bell (?a1235=i-bell on the sample portal): a leader's idea went live, and a question about one.
const ideaRows = () => (sceneName() === 'i-bell' ? IDEA_NOTES.map(([type, title, detail, link, h], i) => ({ id: `idea-${i}`, type, title, detail, link, needs_action: false, read: false, created_at: new Date(Date.now() - h * 3600e3).toISOString() })) : [])

// lead (P1233): a Team Leader's bell. Only the sample needs telling; on a real account the server decides.
export function useBell(role, lead = false) {
  const { profile, real } = useRealMode()
  const feed = useNotificationFeed(real ? profile?.id : null)
  const mark = useMarkRead(profile?.id)
  const readIds = useSyncExternalStore(subscribe, snapshot, snapshot)

  const rows = useMemo(() => {
    if (real) return feed.data || []
    return [...ideaRows(), ...sampleRows(role).filter(forSample(lead))].map(r => (readIds.has(r.id) ? { ...r, read: true } : r))
  }, [real, feed.data, role, readIds, lead])

  const items = useMemo(() => {
    const now = new Date()
    return rows.map(n => toItem(n, role, now))
  }, [rows, role])

  const unread = items.filter(i => i.unread).length

  const markRead = useCallback((ids = null) => {
    if (real) { mark.mutate(ids); return }
    readSample(ids || items.map(i => i.id))
  }, [real, mark, items])

  return { items, unread, markRead, loading: real && feed.isLoading }
}

// P1023 — the Notifications settings list for the role: real (my_notification_list / set_notification_mute) or, for
// sample accounts, the same list kept on this tab. Returns { rows, setMuted(type, muted), loading }.
let sampleMuted = new Set()
const muteListeners = new Set()
const muteSub = fn => { muteListeners.add(fn); return () => muteListeners.delete(fn) }
const muteSnap = () => sampleMuted
export function useNotifPrefs(role, lead = false) {
  const { profile, real } = useRealMode()
  const list = useNotificationList(real ? profile?.id : null)
  const set = useSetNotificationMute(profile?.id)
  const muted = useSyncExternalStore(muteSub, muteSnap, muteSnap)
  const daily = real && (list.data || []).some(r => r.type === 'tracker_day') // P1245: their team's news comes in one message a day
  const rows = useMemo(() => (real ? (list.data || []).map(r => (daily && ['tracker_exam', 'tracker_stuck', 'tracker_move'].includes(r.type) ? { ...r, daily } : r)) : sampleSettings(role).filter(forSample(lead)).map(r => ({ ...r, muted: muted.has(r.type) }))), [real, daily, list.data, role, muted, lead])
  const setMuted = useCallback((type, on) => {
    if (real) { set.mutate({ type, muted: on }); return }
    sampleMuted = new Set(sampleMuted)
    if (on) sampleMuted.add(type); else sampleMuted.delete(type)
    muteListeners.forEach(fn => fn())
  }, [real, set])
  return { rows, setMuted, loading: real && list.isLoading }
}
