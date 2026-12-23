// P1120 — the Team tier's calls on the real database (lib/team1120.js teamApi bound to this app's client). Kept out of
// src/template, which holds sample-only code (templateScan.test.js).
import { supabase } from '../lib/supabase'
import { teamApi } from '../lib/team1120'

export const TEAM = teamApi(supabase)

// P1232: Join our team (migration 365). Booking, moving and canceling go through recruit-call, the same as the site
// (it emails the confirmation), with the private link of their own application.
const rpc = async (fn, args) => {
  const { data, error } = await supabase.rpc(fn, args)
  if (error) throw new Error(error.message)
  return data
}
const call = async body => {
  const { data, error } = await supabase.functions.invoke('recruit-call', { body })
  if (error) { const j = await error.context?.json?.().catch(() => null); throw new Error(j?.error || 'Something went wrong. Try again in a minute.') }
  return data
}
export const JOIN = {
  view: () => rpc('join_team_view'),
  apply: p => rpc('join_team_apply', { p }),
  withdraw: () => rpc('join_team_withdraw'),
  accept: () => rpc('join_team_accept'),
  book: (at, tz, t) => call({ action: 'book', t, at, tz }),
  cancel: t => call({ action: 'cancel', t }),
}
