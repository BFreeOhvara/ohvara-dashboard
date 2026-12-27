import { useEffect, useState } from 'react'
import { GraduationCap } from 'lucide-react'
import { supabase } from '../lib/supabase'
import { useOptionalAuth } from '../hooks/useAuth'
import { useDataSource } from './data'
import { Drawer } from './kit'
import { Pair } from './Pair1181'
import { Row } from './m/AppKit'
import { leaveOauthError } from '../lib/oauth'
import { licensedApi, sure } from '../lib/licensed1278'

// P1278 — Settings › "Not licensed yet?": an agent who picked the wrong one at sign-up. The server says who sees it: their first week, only while they have
// no leads, sales, deals or plan (my_licensed). A yes moves them to the recruit portal (or the short page), with the same sign-in; after that only their
// leader can change it back.
export function NotYet({ phone = false }) {
  const real = useDataSource() === 'real', auth = useOptionalAuth(), me = auth?.profile?.id
  const [api] = useState(() => licensedApi(supabase))
  const [can, setCan] = useState(null) // the account it was asked for
  const [open, setOpen] = useState(false), [busy, setBusy] = useState(false), [err, setErr] = useState('')
  useEffect(() => {
    if (!real || !me) return undefined
    let on = true
    api.can().then(yes => { if (on && yes) setCan(me) }, () => { /* no row: nothing to say */ })
    return () => { on = false }
  }, [real, me, api])
  if (!real || !me || can !== me) return null
  const w = sure(false), close = () => { if (!busy) { setOpen(false); setErr('') } }
  const go = async () => {
    setBusy(true); setErr('')
    try { await api.notYet() } catch (e) {
      if (e.code !== 'signin') { setBusy(false); setErr(e.message); return }
      leaveOauthError(e.message)
      await auth.signOut().catch(() => {})
    }
    window.location.replace('/recruit')
  }
  const sub = 'We’ll move you to the portal that helps you get your license.'
  return (
    <>
      {phone ? <div className="ma-glass ma-list ma-set ma-rise" style={{ marginTop: 12 }}><Row onClick={() => setOpen(true)} lead={<span className="ma-sym is-apricot"><GraduationCap size={16} aria-hidden="true" /></span>} title="Not licensed yet?" sub={sub} /></div>
        : <div className="fx-form-row fx-form-sw" data-not-yet><div className="tp-grow"><b>Not licensed yet?</b><p className="tp-sub">{sub}</p></div><button type="button" className="tp-btn ov-ghost" onClick={() => setOpen(true)}><GraduationCap size={15} aria-hidden="true" />I’m not licensed yet</button></div>}
      <Drawer center open={open} onClose={close} title={w.title} footer={<Pair><button type="button" className="tp-btn ov-ghost" disabled={busy} onClick={close}>Go back</button><button type="button" className="tp-primary fx-accent" disabled={busy} onClick={go} data-not-yet-yes>{busy ? 'One moment…' : w.go}</button></Pair>}>
        <p className="tp-sub">This portal closes for now, and we help you get your license first. You keep the same sign-in. Only your leader can switch you back.</p>
        {err && <p className="tp-sub" role="alert" style={{ color: 'var(--ov-down)' }}>{err}</p>}
      </Drawer>
    </>
  )
}
