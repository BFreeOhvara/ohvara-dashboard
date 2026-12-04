// P1100 — the texting engine, the admin side. Sample store + the real calls (migration 286: admin_sms_engine,
// admin_sms_engine_save). Not applied yet → the panel says so, never an error. The switches (sms_live,
// reactivation_live) are CC-only and only shown here.
import { useCallback, useEffect, useState, useSyncExternalStore } from 'react'
import { supabase } from '../lib/supabase'
import { mergeLeadTypes } from '../lib/reactivation.js'

const ago = m => new Date(Date.now() - m * 60_000).toISOString()
const SEED = {
  settings: { daily_cap: 1000, send_start: '08:00:00', send_end: '20:00:00', link_domain: 'portal.ohvara.com', max_per_run: 30 },
  reactivation: { channel: 'text', text_days: [0, 1, 3, 7, 14, 21], hot_wait_mins: 15, checkin_days: 30, delivered_cents: 1500, intro_on: false, intro_cents: 1000, intro_count: 5 },
  switches: { sms_live: false, reactivation_live: false, numbers: 1 },
  today: { cap: 1000, sent: 412, held: 0, queued: 188, failed: 2, replies: 37, opt_outs: 6, by_priority: { 1: 1, 2: 4, 3: 61, 4: 122 } },
  week: { texted: 2310, stops: 41, stop_rate: 0.0177 },
  replies: [
    { at: ago(3), kind: 'interested', method: 'keyword', action: 'hot', body: 'Yes please call me', agent: 'Marcus Webb' },
    { at: ago(11), kind: 'time', method: 'ai', action: 'booked', body: 'Tomorrow after 3 works', agent: 'Marcus Webb' },
    { at: ago(26), kind: 'stop', method: 'keyword', action: 'dnc', body: 'STOP', agent: 'Tasha Greene' },
    { at: ago(48), kind: 'not_now', method: 'keyword', action: 'checkin_30d', body: 'Not right now, maybe after the holidays', agent: 'Marcus Webb' },
    { at: ago(71), kind: 'question', method: 'ai', action: 'hot', body: 'Is this the one through my bank?', agent: 'Tasha Greene' },
  ],
  templates: [],
  types: mergeLeadTypes(null),
}
let sample = structuredClone(SEED)
const subs = new Set()
const put = next => { sample = next; subs.forEach(f => f()) }
const subscribe = f => { subs.add(f); return () => subs.delete(f) }
const snap = () => sample

export const KIND_WORD = { interested: 'Interested', time: 'Named a time', question: 'Question', not_now: 'Not now', no: 'No', stop: 'STOP', wrong_number: 'Wrong number' }
export const ACTION_WORD = {
  hot: 'Hot lead to agent', link: 'Sent booking link', link_already_sent: 'Link already sent', booked: 'Booked', dnc: 'Never text again',
  checkin_30d: 'Check in after 30 days', already_with_agent: 'Already with agent', duplicate: 'Duplicate',
}

export function useAdmTexting(src) {
  const local = useSyncExternalStore(subscribe, snap)
  const [real, setReal] = useState({ loading: true })
  const refresh = useCallback(async () => {
    if (src !== 'real') return
    const [{ data, error }, ty] = await Promise.all([supabase.rpc('admin_sms_engine'),
      supabase.from('upload_lead_types').select('key, label, texts_live').order('sort')])
    setReal(error ? { missing: true } : { ...data, types: ty.error ? null : mergeLeadTypes(ty.data), loading: false })
  }, [src])
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { refresh() }, [refresh])
  const view = src === 'real' ? real : local
  const save = async next => {
    if (src !== 'real') {
      put({ ...sample, settings: { ...sample.settings, daily_cap: next.daily_cap }, today: { ...sample.today, cap: next.daily_cap },
        reactivation: { ...sample.reactivation, intro_on: next.intro_on, intro_cents: next.intro_cents, intro_count: next.intro_count, hot_wait_mins: next.hot_wait_mins } })
      return
    }
    const { error } = await supabase.rpc('admin_sms_engine_save', { p_daily_cap: next.daily_cap, p_intro_on: next.intro_on,
      p_intro_cents: next.intro_cents, p_intro_count: next.intro_count, p_hot_wait_mins: next.hot_wait_mins })
    if (error) throw new Error(error.message || 'Couldn’t save.')
    await refresh()
  }
  // P1123: turn one lead type's texts on (approves its texts) or off (pauses its campaigns). Admins only (server checks).
  const setTypeLive = async (key, on) => {
    if (src !== 'real') { put({ ...sample, types: sample.types.map(t => (t.key === key ? { ...t, live: on } : t)) }); return }
    const { error } = await supabase.rpc('admin_upload_type_texts', { p_key: key, p_on: on })
    if (error) throw new Error(error.message || 'Couldn’t change it.')
    await refresh()
  }
  return { ...view, refresh, save, setTypeLive }
}
export const resetAdmTexting = () => put(structuredClone(SEED))
