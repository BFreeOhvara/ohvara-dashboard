import { Copy, PenLine } from 'lucide-react'
import { useLocation } from 'react-router-dom'
import { useNote } from '../kit'
import { usePhone } from '../m/phone'
import { LEVEL } from './book.js'
import { sign, useCarriers } from './useAgency'
import { Av, Tag } from './bits'
import { Btn, Card, Pick } from './ui'
import { CARRIERS } from './where'

// P1298 — Carriers, a tab of Pay: can I sell it, my number for the application, which states, what it pays me. P1302: the three numbers are the tabs, like on
// Clients: what needs them (first when there's something), what's on the way, what's ready.
export default function Carriers() {
  const c = useCarriers(), asked = new URLSearchParams(useLocation().search).get('show'), phone = usePhone(), note = useNote()
  const copy = async x => { try { await navigator.clipboard.writeText(x.number); note(`${x.name} number copied`) } catch { note.bad('Couldn’t copy it') } }
  const Sign = ({ x, blue = false }) => <Btn blue={blue} icon={PenLine} onClick={() => { sign(x.name); note('It opens their page to sign. Here we say you did') }} data-sign>Sign it</Btn>
  const open = (x, i) => (
    <li key={x.name} className="nw-row nw-carr is-open" data-carrier={x.at}>
      <Av name={x.name} color={x.at === 'you' ? 'red' : 'gray'} /><span className="nw-row-t"><b>{x.name}</b><small>{x.more}</small></span><Tag color={x.at === 'you' ? 'red' : 'gray'}>{x.line}</Tag>
      {x.at === 'you' && <Sign x={x} blue={i === 0} />}
    </li>
  )
  const ready = x => (
    <li key={x.name} className="nw-row nw-carr" data-carrier="ready">
      <Av name={x.name} color="green" />
      <span className="nw-row-t"><b>{x.name}</b>{phone && <small>{x.states}</small>}{x.more && <small>{x.more}</small>}</span>
      <span className="nw-carr-n"><span className="tp-num">{x.number}</span><button type="button" className="nw-copy" aria-label={`Copy your ${x.name} number`} onClick={() => copy(x)}><Copy size={15} aria-hidden="true" /></button></span>
      {!phone && <span className="nw-carr-s">{x.states}</span>}
      <ul className="nw-carr-p" aria-label={`What ${x.name} pays you`}>{x.pays.map(p => <li key={p.product}>{p.product}<b className="tp-num">{p.pct}%</b></li>)}</ul>
    </li>
  )
  const LISTS = [['you', 'Need you', 'red', c.you, 'Nothing to sign', 'These need you', 'Do these and you can sell them too'], ['wait', 'On the way', 'blue', c.wait, 'Nothing on the way', 'On the way', 'They’re checking it. Nothing to do now'], ['ready', 'Ready to sell', 'green', c.ready, 'None yet', 'Ready to sell', 'Your number goes on the application']]
  const at = LISTS.find(l => l[0] === asked) || LISTS.find(l => l[0] === (c.you.length ? 'you' : c.ready.length ? 'ready' : 'wait')), [k, , , rows, , h, sub] = at
  return (
    <div className="nw-carriers nw-stack" data-pieces="">
      <div className="nw-stats" role="group" aria-label="Your carriers in numbers" data-pieces="">{LISTS.map(([key, title, color, l, none]) => <Pick key={key} on={key === k} color={color} title={title} fig={l.length} small={l.length ? l.slice(0, 2).map(x => x.name).join(', ') + (l.length > 2 ? ` and ${l.length - 2} more` : '') : none} to={`${CARRIERS}&show=${key}`} data-carriers={key} />)}</div>
      <Card title={h} sub={rows.length ? sub : null} aria-label="Your carriers">
        {rows.length > 0 && k === 'ready' && !phone && <div className="nw-cols" aria-hidden="true"><span>Carrier</span><span>Your number</span><span>States</span><span>Pays you, at level {LEVEL}</span></div>}
        {rows.length ? <ul className="nw-rows">{rows.map(k === 'ready' ? ready : open)}</ul> : <div className="nw-none"><b>{at[4]}</b><p>{k === 'you' ? 'When a carrier needs something from you, it’s here first.' : 'It shows here as soon as there’s one.'}</p></div>}
      </Card>
    </div>
  )
}
