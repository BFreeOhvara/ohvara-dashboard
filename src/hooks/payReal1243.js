// P1243, P1284 — the Pay page on the real database (394_p1243_pay.sql, 413_p1284_pay_from_eterna.sql). Every call answers for the person signed in, never for somebody else;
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
  realOk: team => run('pay_real_ok', { p_team: team }),               // the first payments were looked at: everybody sees their own
  who: (tie, yes) => run('pay_who_set', { p_tie: tie, p_yes: yes }),   // is this account that person in Eterna?
  look: (agent, why, m) => run('pay_look', { p_agent: agent, p_why: why, p_month: m }),
}
