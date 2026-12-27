import { useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Info, Loader2 } from 'lucide-react'
import { supabase } from '../../lib/supabase'
import { LicensedCard } from './Licensed'
import { TERMS_VERSION, forgetInviteToken, forgetTermsAgreed, termsAgreedHere } from '../../lib/oauth'
import { forgetLicensed, heldLicensed, licensedApi } from '../../lib/licensed1278'

// P1278 — an invite or a team link, signed in to an account that has no portal yet (new from Google / Apple, or "I already have a leader"). The answer they
// confirmed before Google goes along; without one, or with something missing, nothing changes until the card is filled in. Then: the agent portal on that
// team, or that leader's recruit portal, on this same sign-in.
export function TakeInvite({ token, team, phone, session, onOther, onOff }) {
  const [api] = useState(() => licensedApi(supabase)), nav = useNavigate()
  const [need, setNeed] = useState(null), [stop, setStop] = useState(null)
  const once = useRef(false)
  const done = async r => {
    forgetInviteToken(); forgetLicensed(); forgetTermsAgreed()
    if (r.role === 'agent') return api.open()
    nav('/recruit', { replace: true })
  }
  // Ticked before Google: it goes along every time, because nothing is saved until everything's there.
  const ticked = () => (termsAgreedHere() ? { terms: TERMS_VERSION } : null)
  const missing = r => ({ name: !!r.need_name, phone: !!r.need_phone, terms: !!r.need_terms })
  const send = async body => {
    let r
    try { r = await api.take(token, { ...ticked(), ...body }) } catch (e) { if (['portal', 'gone', 'off', 'email'].includes(e.code)) return setStop(e); throw e }
    if (r.role) return done(r)
    setNeed(missing(r))
    throw new Error('Fill in what’s missing, then try again.')
  }
  useEffect(() => {
    if (once.current) return
    once.current = true
    const held = heldLicensed()
    api.take(token, { ...(held === null ? null : { licensed: held }), ...ticked() }).then(r => (r.role ? done(r) : setNeed(missing(r))), setStop)
  // eslint-disable-next-line react-hooks/exhaustive-deps -- once, when it opens
  }, [])
  useEffect(() => { if (stop?.code === 'off') onOff() }, [stop, onOff])

  if (stop) {
    const mine = stop.code === 'portal'
    return (
      <>
        <span className={`sx-big-ico sx-big-ico--warn${phone ? ' pa-center-ico' : ''}`}><Info size={24} strokeWidth={2} /></span>
        <h2>{mine ? 'You already have your portal' : 'We couldn’t use this invite'}</h2>
        <p className="sx-card-sub" style={{ marginTop: 8 }}>{mine ? 'So the invite wasn’t used. Someone else can still use it.' : stop.message}</p>
        <button type="button" className="sx-btn" style={{ marginTop: 20 }} onClick={() => { forgetInviteToken(); nav('/recruit', { replace: true }) }}>{mine ? 'Open my portal' : 'Back to my page'}</button>
        <div className={phone ? 'pa-alt' : 'sx-center-note'}><button type="button" className="sx-link" onClick={onOther}>Use a different account</button></div>
      </>
    )
  }
  if (!need) return <div className="pub-wait" aria-busy="true"><Loader2 size={24} className="animate-spin" aria-label="Finishing your account" /></div>
  return <LicensedCard phone={phone} session={session} need={need} sub={team ? `You’re joining ${team}.` : null} onSend={send} onSwitch={onOther} />
}
