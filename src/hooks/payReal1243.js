// P1243 — the Pay page on the real database (394_p1243_pay.sql). Every call answers for the person signed in, never for somebody else;
// an admin's look goes through pay_look, which writes it down first.
import { supabase } from '../lib/supabase'

const run = async (fn, args) => { const { data, error } = await supabase.rpc(fn, args); if (error) throw error; return data }
const missing = e => e?.code === 'PGRST202' || e?.code === '42883'       // before the migration: simply off
export const PAY = {
  load: m => run('my_pay', { p_month: m }).catch(e => { if (missing(e)) return null; throw e }),
  set: (p, m) => run('my_pay_set', { p, p_month: m }),
  mark: (key, p, m) => run('my_pay_mark', { p_key: key, p, p_month: m }),
  products: c => run('my_pay_products', { p_carrier: c }),
  real: (yes, m) => run('my_pay_real', { p_yes: yes, p_month: m }),
  erase: m => run('my_pay_erase', { p_month: m }),
}
export const PAY_ADMIN = {
  home: () => run('pay_admin').catch(e => { if (missing(e)) return null; throw e }),
  set: (team, on) => run('pay_set', { p_team: team, p_on: on }),
  real: (team, on) => run('pay_real_set', { p_team: team, p_on: on }),
  keyNew: team => run('pay_key_new', { p_team: team }),
  look: (agent, why, m) => run('pay_look', { p_agent: agent, p_why: why, p_month: m }),
}
