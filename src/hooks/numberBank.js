// P1158 — Admin › Numbers › Number bank, the real side (migration 322 + the number-bank edge function). Before 322 is
// live the page says so and shows nothing real, never an error.
import { supabase } from '../lib/supabase'

const fail = (error, fallback) => new Error(error?.message?.replace(/^.*?: /, '') || fallback)

export async function loadBank() {
  const { data, error } = await supabase.rpc('admin_number_bank')
  if (error) {
    if (error.code === 'PGRST202' || error.code === '42883') return { missing: true }
    throw fail(error, 'Couldn’t load the numbers.')
  }
  return data
}
export async function saveBankSettings(p) {
  const { data, error } = await supabase.rpc('admin_bank_settings_save', { p })
  if (error) throw fail(error, 'Couldn’t save.')
  return data
}
export async function setBankNumber(id, { state = null, carrier = null, status = null }) {
  const { error } = await supabase.rpc('admin_bank_number_set', { p_id: id, p_state: state, p_carrier_registered: carrier, p_status: status })
  if (error) throw fail(error, 'Couldn’t save the number.')
}
export async function dismissSuggestion(id) {
  const { error } = await supabase.rpc('admin_bank_suggestion_dismiss', { p_id: id })
  if (error) throw fail(error, 'Couldn’t dismiss it.')
}
// The edge function: search, buy (with the confirmed total), retire, register. A refusal keeps its code and details
// (confirm_cost comes back with the real total).
export async function bankCall(body) {
  const { data, error } = await supabase.functions.invoke('number-bank', { body })
  if (error) {
    let detail = null
    try { detail = await error.context?.json?.() } catch { /* no body */ }
    const x = new Error(detail?.error || 'Couldn’t reach Twilio. Try again.')
    Object.assign(x, detail || {})
    throw x
  }
  return data
}
