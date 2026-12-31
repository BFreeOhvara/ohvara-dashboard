// P1250 — the old-policy cards on the real database (391_p1250_old_policy.sql).
import { supabase } from '../lib/supabase'

const run = async (fn, args) => { const { data, error } = await supabase.rpc(fn, args); if (error) throw error; return data }
const missing = e => e?.code === 'PGRST202' || e?.code === '42883'       // before the migration: simply off
export const OLD = {
  mine: () => run('my_old_policies').catch(e => { if (missing(e)) return null; throw e }),
  act: (id, act, p = {}) => run('old_policy_act', { p_id: id, p_act: act, p }),
  // P1281 (418): when the call would be, and the question answered on its own (Athena’s link, a sale with no form).
  preview: p => run('old_call_preview', { p }).catch(e => { if (missing(e)) return { on: false }; throw e }), answer: p => run('old_call_answer', { p }),
}
