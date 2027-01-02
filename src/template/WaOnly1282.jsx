// P1282 — the people who only exist in the team's WhatsApp, and the team's sign-up link right next to them, so a leader can copy
// it from here. Without an account they can't submit a deal in Ohvara.
import { useEffect, useState } from 'react'
import { Check, Copy } from 'lucide-react'
import { WEB_ORIGIN } from '../lib/native'
import { useAdminTeam } from './data'
import { useNote } from './kit'
import { useDeals } from './useDeals1282'

const waOnly = people => (people || []).filter(p => !p.agent && !p.row && !p.leader && !p.needsName && p.numbers?.length > 0)
export function WaOnly({ people, api, Line = null }) { // Line (P1302) = the new look's own row in place of the sentence
  const mine = useDeals().on, admin = useAdminTeam(), on = admin ? admin.deals : mine; const note = useNote(); const n = waOnly(people).length
  const [link, setLink] = useState(null); const [copied, setCopied] = useState(false); const show = on && n > 0 && !!api?.joinLink
  useEffect(() => { let gone = false; if (show) api.joinLink().then(l => { if (!gone) setLink(l) }, () => {}); return () => { gone = true } }, [show, api])
  if (!show || !link?.on) return null
  const copy = async () => {
    const url = `${WEB_ORIGIN}/join/${link.code}`
    try { await navigator.clipboard.writeText(url); setCopied(true); setTimeout(() => setCopied(false), 1800) } catch { note.bad(`Couldn’t copy. The link is ${url}`) }
  }
  if (Line) return <Line n={n} copy={copy} copied={copied} whose={admin ? 'the' : 'your'} />
  return <p className="t30-need" data-wa-only={n}><span><b className="tm-mono">{n}</b> {n === 1 ? 'is' : 'are'} WhatsApp only. With an account they can submit their deals here. Send them {admin ? 'the' : 'your'} team’s sign-up link.</span>
    <button type="button" onClick={copy} data-wa-only-copy>{copied ? <Check size={15} aria-hidden="true" /> : <Copy size={15} aria-hidden="true" />} {copied ? 'Copied' : 'Copy the link'}</button></p>
}
