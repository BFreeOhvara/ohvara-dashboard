// P1184 (Brayden, Dec 15) — the Team Leader's "Team sign-up link" card on the Team page (Agents tab). One permanent
// link (portal.ohvara.com/join/<code>) that puts anyone who makes an account from it straight onto the team: Copy, QR
// code, On / Off, and Make a new link (the old one stops working). Leaders only (team_join_link*, migration 340).
import { useEffect, useState } from 'react'
import { Link2, Copy, Check, QrCode, RefreshCw, Download } from 'lucide-react'
import { Drawer, Switch, useNote } from './kit'
import { appQr } from '../lib/appStores'
import { WEB_ORIGIN } from '../lib/native'
import { TheyTellUs } from '../components/shared/TheyTellUs'
import './team1184.css'

const joinUrl = code => `${WEB_ORIGIN}/join/${code}`

// P1262: a leader sees it under their own link, so there it goes by its own name and says who it's for.
export default function TeamJoinLink({ api, real, name = 'Team sign-up link', who = null }) {
  const note = useNote()
  const [link, setLink] = useState(null)
  const [failed, setFailed] = useState(false)
  const [busy, setBusy] = useState(false)
  const [copied, setCopied] = useState(false)
  const [qr, setQr] = useState(null)
  const [showQr, setShowQr] = useState(false)
  const [ask, setAsk] = useState(false)

  useEffect(() => {
    let gone = false
    api.joinLink?.().then(l => { if (!gone) setLink(l) }, () => { if (!gone) setFailed(true) })
    return () => { gone = true }
  }, [api])

  const url = link ? joinUrl(link.code) : ''
  useEffect(() => {
    if (!url) return
    let gone = false
    appQr(url, 480).then(d => { if (!gone) setQr(d) }, () => {})
    return () => { gone = true }
  }, [url])

  if (failed || !api.joinLink) return null
  const sample = real ? '' : ' Sample only'

  const copy = async () => {
    try { await navigator.clipboard.writeText(url); setCopied(true); setTimeout(() => setCopied(false), 1800) } catch { note.bad('Couldn’t copy. Press and hold the link to copy it.') }
  }
  const toggle = async on => {
    setBusy(true)
    try { setLink(await api.joinLinkSet(on)); note((on ? 'Sign-up link is on' : 'Sign-up link is off') + (sample ? '.' + sample : '')) } catch (e) { note.bad(e.message) }
    setBusy(false)
  }
  const fresh = async () => {
    setAsk(false); setBusy(true)
    try { setLink(await api.joinLinkNew()); note('New link made. The old one no longer works.' + sample) } catch (e) { note.bad(e.message) }
    setBusy(false)
  }

  return (
    <section className="fx-tile t59-sec t84-card" aria-labelledby="t84-h" data-join-link>
      <header className="fx-tile-h">
        <span className="t84-ic" aria-hidden="true"><Link2 size={18} /></span>
        <span className="tp-grow">
          <h2 id="t84-h">{name}</h2>
          <p>{who || `Anyone who makes an Ohvara account from this link joins ${link?.team || 'your team'} right away. It never expires.`}</p>
          <TheyTellUs real={!!real} className="" />
        </span>
        {link && <span className="t84-onoff"><small>{link.on ? 'On' : 'Off'}</small><Switch on={!!link.on} label="Team sign-up link on" onChange={v => !busy && toggle(v)} /></span>}
      </header>
      {!link ? <div className="t84-skel" aria-busy="true" /> : (
        <>
          <div className={`t84-row${link.on ? '' : ' is-off'}`}>
            <code className="t84-url" data-join-url>{url.replace(/^https?:\/\//, '')}</code>
            <button type="button" className="tp-primary fx-accent t84-copy" onClick={copy} disabled={!link.on} data-copy-link>
              {copied ? <Check size={16} aria-hidden="true" /> : <Copy size={16} aria-hidden="true" />}{copied ? 'Copied' : 'Copy'}
            </button>
            <button type="button" className="tp-btn ov-ghost" onClick={() => setShowQr(true)} disabled={!link.on || !qr} data-qr-open>
              <QrCode size={16} aria-hidden="true" />QR code
            </button>
          </div>
          <div className="t84-foot">
            <small>{link.on
              ? <><b className="tm-mono">{link.joined ?? 0}</b> joined from a link so far</>
              : 'Off: the link shows “no longer active”. Turn it on to take sign-ups again.'}</small>
            <button type="button" className="t84-new" onClick={() => setAsk(true)} disabled={busy} data-new-link>
              <RefreshCw size={14} aria-hidden="true" />Make a new link
            </button>
          </div>
        </>
      )}

      <Drawer open={showQr} onClose={() => setShowQr(false)} center title="Team sign-up link" sub={link?.team}>
        <div className="t84-qr">
          {qr && <img src={qr} alt={`QR code for ${url}`} width="240" height="240" />}
          <code className="t84-url">{url.replace(/^https?:\/\//, '')}</code>
          {qr && <a className="tp-btn ov-ghost" href={qr} download={`${link?.code || 'team'}-signup-qr.png`}><Download size={16} aria-hidden="true" />Download</a>}
        </div>
      </Drawer>

      <Drawer open={ask} onClose={() => setAsk(false)} center title="Make a new link?" sub="The old link stops working"
        footer={<><button type="button" className="tp-primary fx-accent" onClick={fresh} disabled={busy} data-confirm-new>Make a new link</button><button type="button" className="tp-btn ov-ghost" onClick={() => setAsk(false)}>Keep this one</button></>}>
        <p className="tp-sub">Anyone who opens the old link sees “This link is no longer active”. Share the new one wherever the old one was pinned. People already on your team stay on it.</p>
      </Drawer>
    </section>
  )
}
