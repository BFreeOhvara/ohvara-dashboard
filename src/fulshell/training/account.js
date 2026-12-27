import { useEffect } from 'react'
import { mergeProgress, sameProgress } from './model.js'
import { localProgress, putProgress, onProgress } from './store.js'

// P1275 — a signed-in VA's training is saved with their account (training_progress.va_lessons, migration 401), so what they
// finish on a computer is done on their phone too. This browser's copy stays: it shows at once, works offline, and what was
// already in it goes to the account the first time. Both sides only ever add: a passed lesson is never taken back.
const AGAIN = 60000 // looking at the app again asks once more, at most once a minute
const db = () => import('../../lib/supabase.js').then(m => m.supabase)

export function useAccountTraining(account) {
  const id = account?.live ? account.id : null
  const name = account?.name
  useEffect(() => {
    if (!id || !name) return undefined
    let gone = false, saved = null, asked = 0, busy = false, again = false
    // Reads what the account has, adds this browser's, and saves only if this browser knew more.
    const sync = async () => {
      if (busy) { again = true; return }
      busy = true
      try {
        const sb = await db()
        if (!saved || Date.now() - asked > AGAIN) {
          const { data, error } = await sb.from('training_progress').select('va_lessons').eq('rep_id', id).maybeSingle()
          if (error) throw error
          saved = mergeProgress(data?.va_lessons, null)
          asked = Date.now()
        }
        if (gone) return
        const all = mergeProgress(saved, localProgress(name))
        if (!localProgress(name) || !sameProgress(all, localProgress(name))) putProgress(name, all)
        if (sameProgress(all, saved)) return
        const { data, error } = await sb.rpc('save_va_training', { p: { results: all.results, practised: all.practised } })
        if (error) throw error
        saved = mergeProgress(data, null)
      } catch (e) {
        console.warn('[training] not saved to the account yet, this browser keeps it', e?.message || e)
      } finally {
        busy = false
        if (again && !gone) { again = false; sync() }
      }
    }
    sync()
    const stop = onProgress(sync)
    const back = () => { if (document.visibilityState === 'visible' && Date.now() - asked > AGAIN) sync() }
    document.addEventListener('visibilitychange', back)
    return () => { gone = true; stop(); document.removeEventListener('visibilitychange', back) }
  }, [id, name])
}
