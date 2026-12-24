// P1241 — call sheets on the real database (376_p1241_call_sheet.sql). Kept out of src/template, which holds sample-only code.
import { useCallback } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { supabase } from '../lib/supabase'
import { createSheets, forgetAll } from '../lib/callSheetStore1241'

const run = async (fn, args) => { const { data, error } = await supabase.rpc(fn, args); if (error) throw error; return data }
const missing = e => e?.code === 'PGRST202' || e?.code === '42883'       // before the migration: simply off
const api = {
  list: () => run('my_call_sheets').catch(e => { if (missing(e)) return { on: false, sheets: [] }; throw e }),
  get: ({ id = null, lead = null }) => run('call_sheet_get', { p_id: id, p_lead: lead }),
  save: (id, patch) => run('call_sheet_save', { p_id: id, p_patch: patch }),
  sold: (id, sale) => run('call_sheet_sold', { p_id: id, p_sale: sale }),
  approved: (id, draft) => run('call_sheet_approved', { p_id: id, p_draft: draft }),
  notSold: (id, reason, at) => run('call_sheet_not_sold', { p_id: id, p_reason: reason, p_next_at: at }),
  wrong: id => run('call_sheet_wrong', { p_id: id }),
  deleteHealth: id => run('call_sheet_health_delete', { p_id: id }),
  stats: days => run('call_sheet_stats', { p_days: days }),
}

let mine = null
// One store per signed-in person. A different person (or none) starts clean, and nothing typed stays in the browser.
export function realSheets(user) {
  if (mine?.user === user) return mine.store
  mine?.store.forget()
  mine = { user, store: createSheets({ api, user, storage: window.localStorage, online: () => navigator.onLine !== false }) }
  mine.store.load()
  return mine.store
}
supabase.auth.onAuthStateChange?.(event => { if (event === 'SIGNED_OUT') { mine?.store.forget(); mine = null; forgetAll(window.localStorage) } })

// A result changed leads, clients and the board: every screen reads itself again.
export function useAllAgain() { const qc = useQueryClient(); return useCallback(() => { qc.invalidateQueries() }, [qc]) }
