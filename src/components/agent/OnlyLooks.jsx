// P1288 — the page side of an account that only looks (lib/onlyLooks1288.js). For everybody else this does nothing at all.
import { useEffect } from 'react'
import { useAuth } from '../../hooks/useAuth'
import { supabase } from '../../lib/supabase'
import { leaves, lookNo, onlyLooks, setLooking } from '../../lib/onlyLooks1288'

export function OnlyLooks({ real }) {
  const { profile, refreshProfile } = useAuth()
  const looks = onlyLooks(profile), open = looks && !!profile.ghost_real_at, on = open && real

  // Its real side opens by itself, once a new password was set. The server decides.
  useEffect(() => {
    if (!looks || open) return
    supabase.rpc('ghost_open').then(({ data }) => { if (data) refreshProfile() })
  }, [looks, open]) // eslint-disable-line react-hooks/exhaustive-deps

  // Call, Text, Email and WhatsApp are links: nothing for the server to refuse, so they stop here. Everything else asks the server.
  useEffect(() => {
    if (!on) return undefined
    const stop = e => { const a = e.target?.closest?.('a[href]'); if (a && leaves(a.getAttribute('href'))) { e.preventDefault(); e.stopPropagation(); lookNo() } }
    const was = window.open, own = Object.getOwnPropertyDescriptor(navigator, 'share')
    window.open = (url, ...rest) => (leaves(url) ? (lookNo(), null) : was.call(window, url, ...rest))
    if (typeof navigator.share === 'function') Object.defineProperty(navigator, 'share', { configurable: true, value: async () => { lookNo() } })
    document.addEventListener('click', stop, true); document.addEventListener('auxclick', stop, true)
    return () => {
      document.removeEventListener('click', stop, true); document.removeEventListener('auxclick', stop, true)
      window.open = was
      if (own) Object.defineProperty(navigator, 'share', own); else delete navigator.share
    }
  }, [on])
  useEffect(() => () => setLooking(false), [])
  setLooking(on)   // set before the pages below it ask for anything
  return null
}
