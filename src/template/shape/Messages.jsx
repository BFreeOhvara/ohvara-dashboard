import { useEffect, useRef, useState } from 'react'
import { useSampleActions, useSampleThreads } from '../data'
import { Avatar } from '../kit'
import { useSendBox } from '../useSendBox'
import { SUPPORT_NAME, isSupport, pinSupport } from '../support911'
import { usePhone } from '../m/phone'
import { Btn, Card, Page } from './ui'

// P1293 — Messages, in one place (the icon by the bell). With one conversation it's just open. More than one (people who text their number,
// or our team while Servicing is on) and the list is beside it.
export default function Messages() {
  const { data: rows } = useSampleThreads(), { sendMessage, readThread } = useSampleActions(), phone = usePhone()
  const list = pinSupport(rows, () => true), many = list.length > 1, [sel, setSel] = useState(null)
  const t = list.find(x => x.id === sel) || (many && phone ? null : list.find(x => x.unread > 0) || list[0]), sup = t && isSupport(t), end = useRef(null)
  const { text, setText, busy, submit } = useSendBox(v => sendMessage(t.id, v)), who = sup ? SUPPORT_NAME : 'our team', n = t?.messages.length
  useEffect(() => { if (t?.unread > 0) readThread(t.id) }, [t?.id, t?.unread, readThread])
  useEffect(() => { const el = end.current; if (el) el.scrollTop = el.scrollHeight }, [t?.id, n])
  const names = x => (isSupport(x) ? SUPPORT_NAME : `About ${x.name}`)
  return (
    <Page title="Messages" tabbed={false} className="nw-msgs" back={t && many && phone ? { to: '/messages', label: 'Messages' } : null}>
      <div className={many ? 'nw-msgs-b is-many' : 'nw-msgs-b'}>
        {many && !(phone && t) && <Card className="nw-threads" aria-label="Conversations"><ul className="nw-rows">{list.map(x => (
          <li key={x.id} className={`nw-row${x.id === t?.id ? ' is-on' : ''}`}><button type="button" className="nw-cover tp-bare" aria-label={`Open ${names(x)}`} onClick={() => setSel(x.id)} /><Avatar name={x.name} />
            <span className="nw-row-t"><b>{names(x)}</b><small>{x.messages.at(-1)?.text || 'No messages yet'}</small></span>{x.unread > 0 && <span className="nw-row-e"><span className="fx-badge is-in">{x.unread}</span></span>}</li>))}</ul></Card>}
        {t && <section className="fx-tile nw-card nw-conv" aria-label={names(t)}>
          <header className="nw-conv-h"><Avatar name={sup ? SUPPORT_NAME : t.name} /><div><h2>{names(t)}</h2><p>{sup ? 'Your account, billing, leads, anything. We answer, usually the same day.' : 'Our team. The client doesn’t see this.'}</p></div></header>
          <div className="nw-conv-b" ref={end} tabIndex={0} role="log" aria-label="Messages">{t.messages.map(m => <div key={m.id} className={`tp-bub${m.from === 'me' ? ' me' : ''}`}>{m.text}<small>{m.from === 'me' ? 'You' : sup ? SUPPORT_NAME : 'Our team'} · {m.at}</small></div>)}
            {!n && <p className="nw-quiet">Write to {who}. We answer, usually the same day.</p>}</div>
          <form className="nw-conv-f" onSubmit={submit}><input className="tp-input" aria-label={`Message ${who}`} placeholder={`Message ${who}…`} value={text} onChange={e => setText(e.target.value)} /><Btn blue type="submit" disabled={!text.trim() || busy}>Send</Btn></form>
        </section>}
      </div>
    </Page>
  )
}
