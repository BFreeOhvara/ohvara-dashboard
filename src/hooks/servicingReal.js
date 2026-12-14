// P1011 — Servicing open or Coming soon, from the server (servicing_open(), migration 333). Until the answer comes
// back it reads closed, so nothing offers a buy it can't keep. Admins flip it (admin_servicing_open).
import { useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'
import { loadServicingOpen, setServicingOpen } from '../lib/servicing1011.js'

function useRealServicingOpen() {
  const [open, setOpen] = useState(false)
  useEffect(() => {
    let live = true
    loadServicingOpen(supabase).then(v => { if (live) setOpen(v) })
    return () => { live = false }
  }, [])
  return open
}

export const REAL_SERVICING = {
  useOpen: useRealServicingOpen,
  set: on => setServicingOpen(supabase, on),
}
