// P1172 — Admin › Agents: how many devices each agent signed in on this week, and how many times a newer sign-in
// pushed another device off (forced sign-outs). Several forced sign-outs in a week = possible account sharing.
// Real: admin_device_stats() (migration 334), read once per page load. Sample: made-up counts on the first agents.
import { useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'
import { onAccountReset } from '../lib/accountScope.js'
import { useAdmSource } from './data'
import { sampleSignins } from './signinsWords1172'
export { SHARING_AT, signinLine, sampleSignins } from './signinsWords1172'

let cache = null
let pending = null
// P1173: admin data; cleared when the account changes.
onAccountReset(() => { cache = null; pending = null })
function load() {
  if (!pending) {
    pending = supabase.rpc('admin_device_stats').then(({ data, error }) => { cache = error ? {} : (data || {}); return cache }, () => (cache = {}))
  }
  return pending
}

// { [agentId]: { devices, forced, web, phone } }
export function useSignins(ids = []) {
  const real = useAdmSource() === 'real'
  const [map, setMap] = useState(() => (real ? cache || {} : null))
  useEffect(() => {
    if (!real) return undefined
    let live = true
    load().then(m => { if (live) setMap(m) })
    return () => { live = false }
  }, [real])
  return real ? map || {} : sampleSignins(ids)
}
