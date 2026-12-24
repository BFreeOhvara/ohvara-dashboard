// P1242 — the real data behind Overview's announcements and the call panel's questions. Kept out of src/template, which
// holds sample-only code. Nothing shows until the server says the team is switched on; a failed read shows nothing either.
import { useEffect, useMemo } from 'react'
import { supabase } from '../lib/supabase'
import { newsApi, interviewApi } from '../lib/news1242'
import { useKept } from './useKept'
import { keptSnap } from '../lib/keep'

const NEWS = newsApi(supabase)
const INTERVIEW = interviewApi(supabase)
const EVERY = 3 * 60e3   // a contest's standings while Overview stays open

export function useRealNews(on, watch = true) {
  const { data, reload, put } = useKept('team-news', NEWS.mine, on)
  useEffect(() => {
    if (!on || !watch) return undefined
    const see = () => { if (document.visibilityState === 'visible') reload() }
    const t = setInterval(see, EVERY)
    document.addEventListener('visibilitychange', see)
    return () => { clearInterval(t); document.removeEventListener('visibilitychange', see) }
  }, [on, watch, reload])
  const api = useMemo(() => {
    const then = fn => async (...a) => { const r = await fn(...a); await reload(); return r }
    return {
      // it leaves the screen at once; if saving that failed, the next read brings it back
      read: id => { if (data) put({ ...data, rows: data.rows.map(a => (a.id === id ? { ...a, read: true } : a)) }); NEWS.read(id).catch(() => {}) },
      save: then(v => NEWS.save(v, data?.team)), end: then(NEWS.end), remove: then(NEWS.remove),
    }
  }, [data, put, reload])
  return on && data?.on ? { on: true, leader: data.leader === true, discord: data.discord === true, recruits: data.recruits_on === true, alertsLeft: data.alerts_left ?? 0, now: data.seen, api, rows: data.rows } : null
}

export function useRealInterview(app, on) {
  const key = `interview:${app}`
  const { data, put } = useKept(key, () => INTERVIEW.sheet(app), on && !!app)
  if (!on || !data?.on) return null
  const now = () => keptSnap(key).data || data   // two answers saving at once both stay
  return {
    list: data.list, answers: data.answers || {},
    answer: async (x, a) => { await INTERVIEW.answer(app, x.id, a); const d = now(); const answers = { ...d.answers }; if (a) answers[x.id] = { q: x.q, a }; else delete answers[x.id]; put({ ...d, answers }) },
    save: async list => { await INTERVIEW.list(list); put({ ...now(), list }) },
  }
}
