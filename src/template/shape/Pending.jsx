import { useState } from 'react'
import { Mail, Smartphone } from 'lucide-react'
import { useNote } from '../kit'
import { ago, shownPhone } from '../../lib/team1120'
import { Btn } from './ui'

// P1293 — invites that went out and weren't used yet: send again, or take it back.
export function Pending({ invites, api, reload }) {
  const note = useNote(), [busy, setBusy] = useState('')
  if (!invites.length) return null
  const go = async (id, fn, ok) => { setBusy(id); try { await fn(); await reload(); note(`${ok}. Sample only`) } catch (e) { note.bad(e.message) } setBusy('') }
  return (
    <section className="nw-group" aria-label="Waiting for an answer"><h3 className="nw-kick">Waiting for an answer<b>{invites.length}</b></h3>
      <ul className="nw-rows">{invites.map(i => {
        const text = i.channel === 'sms', Icon = text ? Smartphone : Mail
        return <li key={i.id} className="nw-row" data-invite={i.id}><Icon size={18} aria-hidden="true" /><span className="nw-row-t"><b>{text ? shownPhone(i.to) : i.to}</b><small>Sent {ago(i.sent_at).toLowerCase()}</small></span>
          <span className="nw-row-e"><Btn disabled={!!busy} onClick={() => go(i.id, () => api.invite(i.channel, i.to), 'Sent again')}>Send again</Btn><Btn disabled={!!busy} onClick={() => go(i.id, () => api.inviteCancel(i.id), 'Invite taken back')}>Take back</Btn></span></li>
      })}</ul>
    </section>
  )
}
