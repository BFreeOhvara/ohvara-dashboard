import { Navigate } from 'react-router-dom'
import { Copy, PenLine } from 'lucide-react'
import { useNote } from '../kit'
import { usePhone } from '../m/phone'
import { LEVEL } from './book.js'
import { sign, useCarriers, useInAgency } from './useAgency'
import { Btn, Card, Page } from './ui'

// P1293 — Your carriers, one line each: can I sell it, my number for the application, which states, what it pays me. First whatever waits on
// them. It isn't a tab: a line on Overview, their picture and Search open it. Settings' list of carriers fills itself from this later.
export default function Carriers() {
  const inside = useInAgency(), c = useCarriers(), phone = usePhone(), note = useNote()
  if (!inside) return <Navigate to="/" replace />
  const copy = async x => { try { await navigator.clipboard.writeText(x.number); note(`${x.name} number copied`) } catch { note.bad('Couldn’t copy it') } }
  const open = (x, i) => (
    <li key={x.name} className="nw-row nw-carr is-open" data-carrier={x.at}>
      <span className="nw-row-t"><b>{x.name}</b><small>{x.line}. {x.more}</small></span>
      {x.at === 'you' && <Btn blue={i === 0} icon={PenLine} onClick={() => { sign(x.name); note('It opens their page to sign. Here we say you did') }} data-sign>Sign it</Btn>}
    </li>
  )
  const ready = x => (
    <li key={x.name} className="nw-row nw-carr" data-carrier="ready">
      <span className="nw-row-t"><b>{x.name}</b>{phone && <small>{x.states}</small>}{x.more && <small>{x.more}</small>}</span>
      <span className="nw-carr-n"><span className="tp-num">{x.number}</span><button type="button" className="nw-copy" aria-label={`Copy your ${x.name} number`} onClick={() => copy(x)}><Copy size={15} aria-hidden="true" /></button></span>
      {!phone && <span className="nw-carr-s">{x.states}</span>}
      <ul className="nw-carr-p" aria-label={`What ${x.name} pays you`}>{x.pays.map(p => <li key={p.product}>{p.product}<b className="tp-num">{p.pct}%</b></li>)}</ul>
    </li>
  )
  const group = (title, rows, draw, more = null) => rows.length > 0 && <section className="nw-group" aria-label={title}><h3 className="nw-kick">{title}<b>{rows.length}</b></h3>{more}<ul className="nw-rows">{rows.map(draw)}</ul></section>
  return (
    <Page title="Your carriers" tabbed={false} back={{ to: '/', label: 'Overview' }} className="nw-carriers">
      <Card aria-label="Your carriers">
        {group('Needs you', c.you, open)}
        {group('On the way', c.wait, open)}
        {group('Ready to sell', c.ready, ready, !phone && <div className="nw-cols" aria-hidden="true"><span>Carrier</span><span>Your number</span><span>States</span><span>Pays you, at level {LEVEL}</span></div>)}
      </Card>
    </Page>
  )
}
