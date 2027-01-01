import { useState } from 'react'
import { Mail } from 'lucide-react'
import { Drawer, useNote } from './kit'
import { stepWord } from '../lib/tracker1223.js'
import { pagesToSend } from '../lib/team1244.js'
import './turns1300.css'

// P1300 (gap 1) — the people who were on the list before pages went out by themselves. Nobody gets one unless a leader taps it here: every name has a
// tick, and the emails go one by one. Whoever is new from now on gets theirs on their own.
const KEY = 'ohvara-pages-later' // "Not now" on this device, until somebody else has no page
const kept = () => { try { return localStorage.getItem(KEY) || '' } catch { return '' } }
const many = n => `${n} ${n === 1 ? 'person' : 'people'}`
const good = e => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(String(e || '').trim())

export function SendPages({ people, api, onOpen, reload }) {
  const list = pagesToSend(people), can = list.filter(p => good(p.mail)), who = can.map(p => p.id).sort().join()
  const note = useNote(), [later, setLater] = useState(kept), [open, setOpen] = useState(false), [off, setOff] = useState(() => new Set()), [said, setSaid] = useState({}), [busy, setBusy] = useState(false)
  const on = p => !off.has(p.id) && !(p.early && !off.has(`+${p.id}`)) && !said[p.id], go = can.filter(on)
  const tick = p => setOff(s => { const n = new Set(s), k = p.early ? `+${p.id}` : p.id; if (n.has(k)) n.delete(k); else n.add(k); return n })
  const hide = () => { setLater(who); try { localStorage.setItem(KEY, who) } catch { /* private window: it's back next time */ } }
  const send = async () => {
    setBusy(true); let n = 0
    for (const p of go) { // one by one, so a wrong address stops only its own
      const r = await api.send(p.id, p.mail).then(x => (x?.sent === false ? 'Didn’t go out' : 'Sent'), e => e.message || 'Didn’t go out')
      if (r === 'Sent') n++
      setSaid(s => ({ ...s, [p.id]: r }))
    }
    setBusy(false); await reload?.()
    if (n === go.length) { setOpen(false); setSaid({}); note(`Sent to ${many(n)}`) } else note.bad(`${many(go.length - n)} didn’t get it. The list says why.`)
  }
  const shut = () => { if (busy) return; setOpen(false); setSaid({}) }
  if ((!can.length || later === who) && !open) return null
  const rows = [...new Map([...can, ...list].map(p => [p.id, p])).values()]
  return <>
    {can.length > 0 && later !== who && <section className="t44-card" aria-label="People without their page" data-no-page={can.length}><p><b>{many(can.length)} {can.length === 1 ? 'doesn’t' : 'don’t'} have their page yet</b><small>It shows them what’s next, one step at a time. Anyone who signs up gets theirs by itself. For everybody else, you decide.</small></p>
      <div className="t44-two"><button type="button" className="tp-primary fx-accent" onClick={() => setOpen(true)} data-pages-open><Mail size={15} aria-hidden="true" />{can.length === 1 ? 'Send their page' : 'Send everybody their page'}</button><button type="button" className="tp-btn ov-ghost" onClick={hide} data-pages-later>Not now</button></div></section>}
    <Drawer open={open} onClose={shut} title="Send everybody their page" sub="One email each, from you" footer={<button type="button" className="tp-primary fx-accent" disabled={busy || !go.length} onClick={send} data-pages-send>{busy ? 'Sending' : go.length ? `Send ${go.length === 1 ? '1 page' : `${go.length} pages`}` : 'Nobody is ticked'}</button>}>
      <div data-pages>
        <ul className="sp13-list">{rows.map(p => <li key={p.id} data-page-for={p.id}>{good(p.mail) ? <label><input type="checkbox" checked={on(p) || said[p.id] === 'Sent'} disabled={busy || !!said[p.id]} onChange={() => tick(p)} /><span><b>{p.name}</b><small>{p.mail} · {stepWord(p.step)}</small></span>{said[p.id] && <em className={said[p.id] === 'Sent' ? '' : 'is-bad'}>{said[p.id]}</em>}</label>
          : <div className="sp13-row"><span><b>{p.name}</b><small>No email yet · {stepWord(p.step)}</small></span><button type="button" className="fx-pillbtn" onClick={() => { shut(); onOpen(p.id) }} data-page-add={p.id}>Add it</button></div>}</li>)}</ul>
        <p className="sp13-none">The link in it signs them in. After that it’s one email a day at most, only when something is waiting for them, and they can turn those off.</p>
      </div>
    </Drawer>
  </>
}
