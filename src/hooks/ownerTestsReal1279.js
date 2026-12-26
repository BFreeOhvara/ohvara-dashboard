import { supabase } from '../lib/supabase'
import { callDeedstone } from '../lib/deedstoneCall'

// P1279 — Tests that need you, for real. The browser never says which phone or number: the server knows.
const rpc = async (fn, args) => {
  const { data, error } = await supabase.rpc(fn, args)
  if (error) throw new Error(error.message)
  return data?.tests || []
}
export const OWNER_TESTS = {
  list: () => rpc('owner_tests'),
  ready: test => callDeedstone(supabase, 'test_ready', { test }),
  start: test => callDeedstone(supabase, 'test_call', { test }),
  heard: (run, heard) => rpc('owner_test_heard', { p_run: run, p_heard: heard }),
}
