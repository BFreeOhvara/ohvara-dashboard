// P1161 — Fresh leads open or Coming soon, from the server (fresh_leads_open(), migration 325). Until the answer
// comes back it reads closed, so nothing offers a buy it can't keep. Admins flip it (admin_fresh_leads_open).
import { useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'
import { loadFreshOpen, setFreshOpen } from '../lib/freshLeads1161.js'

function useRealFreshOpen() {
  const [open, setOpen] = useState(false)
  useEffect(() => {
    let live = true
    loadFreshOpen(supabase).then(v => { if (live) setOpen(v) })
    return () => { live = false }
  }, [])
  return open
}

export const REAL_FRESH = {
  useOpen: useRealFreshOpen,
  set: on => setFreshOpen(supabase, on),
}
