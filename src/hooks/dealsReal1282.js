// P1282 — submitted deals on the real database (407_p1282_submit_deal.sql). Kept out of src/template, which holds sample-only code.
import { supabase } from '../lib/supabase'
import { createDeals, forgetAll } from '../lib/deals1282'

const run = async (fn, args) => { const { data, error } = await supabase.rpc(fn, args); if (error) throw error; return data }
const missing = e => e?.code === 'PGRST202' || e?.code === '42883'       // before the migration: simply off
const api = {
  list: () => run('my_deals').catch(e => { if (missing(e)) return { on: false, deals: [], sheets: [] }; throw e }),
  get: id => run('deal_get', { p_id: id }), submit: (id, p) => run('deal_submit', { p_id: id, p }),
  approved: (id, draft) => run('deal_approved', { p_id: id, p_draft: draft }), change: (id, p) => run('deal_change', { p_id: id, p }), takeBack: id => run('deal_take_back', { p_id: id }),
  sheetApproved: (id, draft) => run('call_sheet_approved', { p_id: id, p_draft: draft }),
}
export const teamPlace = () => run('my_team_place').catch(e => { if (missing(e)) return null; throw e })

let mine = null
// One store per signed-in person. A different person (or none) starts clean, and nothing typed stays in the browser.
export function realDeals(user) {
  if (mine?.user === user) return mine.store
  mine?.store.forget()
  mine = { user, store: createDeals({ api, user, storage: window.localStorage, online: () => navigator.onLine !== false }) }
  mine.store.load()
  return mine.store
}
supabase.auth.onAuthStateChange?.(event => { if (event === 'SIGNED_OUT') { mine?.store.forget(); mine = null; forgetAll(window.localStorage) } })
