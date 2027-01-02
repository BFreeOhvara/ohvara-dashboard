import { useEffect, useState } from 'react'
import { Copy, Check, Share2, RefreshCw, UserPlus, CalendarX } from 'lucide-react'
import { Drawer, Switch, useNote } from './kit'
import { appQr } from '../lib/appStores'
import { leaderUrl, shortUrl, shareWords, askWhen } from '../lib/leaderLink1225.js'
import './leaderLink1225.css'

// P1225 (Brayden, Dec 21) — "My sign-up link", for a Team Leader who has already met someone: they scan the code off his
// phone (or tap the link), fill in one short form, and land in Agents under him. No recruitment call. Opened from
// Add on the Team page (P1244). Leaders only, each their own (leader_link*, migration 357); an admin has none.

// "Marcus still has a call booked": the leader met them, so does the call go? Never decided for him.
export function LeaderCallAsks({ ll, real, onDone, Line = null }) {
  const note = useNote()
  const [busy, setBusy] = useState(false)
  const asks = ll.link?.asks || []
  if (!asks.length) return null
  const answer = async (a, cancel) => {
    setBusy(true)
    try {
      ll.setLink(await ll.api.linkCall(a.id, cancel))
      note(`${cancel ? `Call canceled. ${a.name.split(' ')[0]} gets an email` : 'Call kept'}${real ? '' : '. Sample only'}`)
      await onDone?.()
    } catch (e) { note.bad(e.message || 'That didn’t work. Try again.'); ll.load() }
    setBusy(false)
  }
  if (Line) return asks.map((a, n) => <Line key={a.id} a={a} n={n} when={askWhen(a.at)} busy={busy} yes={() => answer(a, true)} no={() => answer(a, false)} />) // the new look draws its own line (P1302)
  return (
    <ul className="t25-asks" aria-label="Calls to cancel or keep">{asks.map(a => (
      <li key={a.id} data-call-ask={a.id}>
        <CalendarX size={18} aria-hidden="true" />
        <span className="tp-grow"><b>{a.name} signed up with your link</b><small>They still have a call booked {askWhen(a.at)}. Cancel it?</small></span>
        <span className="t25-ask-b">
          <button type="button" className="tp-primary fx-accent" disabled={busy} onClick={() => answer(a, true)}>Cancel the call</button>
          <button type="button" className="tp-btn ov-ghost" disabled={busy} onClick={() => answer(a, false)}>Keep it</button>
        </span>
      </li>
    ))}</ul>
  )
}

// P1262: children = the team's own link (TeamJoinLink), under the leader's.
export function LeaderLinkSheet({ ll, real, open, onClose, onAdd, children }) {
  const note = useNote()
  const [qr, setQr] = useState(null)
  const [copied, setCopied] = useState(false)
  const [busy, setBusy] = useState(false)
  const [ask, setAsk] = useState(false)
  const { link } = ll
  const slug = link?.slug
  useEffect(() => {
    if (!slug || !open) return undefined
    let gone = false
    appQr(leaderUrl(slug), 1000).then(d => { if (!gone) setQr({ slug, d }) }, () => {})
    return () => { gone = true }
  }, [slug, open])
  if (!link?.leader) return null
  const sample = real ? '' : '. Sample only'
  const canShare = typeof navigator !== 'undefined' && typeof navigator.share === 'function'
  const copy = async () => {
    try { await navigator.clipboard.writeText(leaderUrl(slug)); setCopied(true); setTimeout(() => setCopied(false), 1800) } catch { note.bad('Couldn’t copy. Press and hold the link to copy it.') }
  }
  const share = async () => { try { await navigator.share(shareWords(slug)) } catch (e) { if (e?.name !== 'AbortError') copy() } }
  const save = async (fn, done) => {
    setBusy(true)
    try { ll.setLink(await fn()); note(done + sample); setAsk(false) } catch (e) { note.bad(e.message || 'That didn’t work. Try again.') }
    setBusy(false)
  }
  return (
    <Drawer open={open} onClose={() => { setAsk(false); onClose() }} title={children ? 'Sign-up links' : 'My sign-up link'} sub={children ? 'Yours first, the team’s below' : 'For people you’ve already met. No call to book.'}>
      <div className="t25" data-leader-sheet>
        {children && <div className="t25-head"><h3>My link</h3><p>For people you’ve already met. No call to book.</p></div>}
        <div className={`t25-qr${link.on ? '' : ' is-off'}`}>
          {qr?.slug === slug ? <img src={qr.d} alt={`QR code for ${shortUrl(slug)}`} width="1000" height="1000" /> : <span className="t25-wait" aria-busy="true" />}
          {!link.on && <b>Link is off</b>}
        </div>
        <code className="t25-url" data-leader-url>{shortUrl(slug)}</code>
        <div className="t25-acts">
          <button type="button" className="tp-primary fx-accent" onClick={copy} disabled={!link.on} data-copy-link>{copied ? <Check size={16} aria-hidden="true" /> : <Copy size={16} aria-hidden="true" />}{copied ? 'Copied' : 'Copy link'}</button>
          {canShare && <button type="button" className="tp-btn ov-ghost" onClick={share} disabled={!link.on}><Share2 size={16} aria-hidden="true" />Share</button>}
        </div>
        <p className="t25-how">They scan it and fill in one short form. Their own page opens right there, and they show up in Agents. Only you get a ping.</p>

        <div className="t25-set">
          <div className="t25-line"><span className="tp-grow"><b>Link is {link.on ? 'on' : 'off'}</b><small>{link.on ? `${link.uses || 0} ${link.uses === 1 ? 'person has' : 'people have'} used it` : 'Opens the normal form, with a call to book'}</small></span>
            <Switch on={!!link.on} label="My sign-up link on" onChange={v => !busy && save(() => ll.api.linkSet({ on: v }), v ? 'Your link is on' : 'Your link is off')} /></div>
          {ask ? <div className="t25-ask"><p>Your old link and QR code stop working. Get a new one?</p>
            <button type="button" className="tp-primary fx-accent" disabled={busy} onClick={() => save(() => ll.api.linkSet({ reset: true }), 'New link ready. The old one is dead')} data-reset-yes>Get a new link</button>
            <button type="button" className="tp-btn ov-ghost" onClick={() => setAsk(false)}>Keep this one</button></div>
            : <button type="button" className="t25-text" onClick={() => setAsk(true)} data-reset><RefreshCw size={14} aria-hidden="true" />Get a new link</button>}
        </div>
        {onAdd && <button type="button" className="t25-text" onClick={onAdd} data-add-recruit><UserPlus size={14} aria-hidden="true" />Or type them in yourself</button>}
        {children && <div className="t25-team" data-team-link>{children}</div>}
      </div>
    </Drawer>
  )
}
