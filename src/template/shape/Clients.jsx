import { useState } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { Check, ChevronRight, LifeBuoy, Search, UserPlus } from 'lucide-react'
import { useSampleActions } from '../data'
import { Drawer, useNote } from '../kit'
import { AddClients } from '../AddClients891'
import { CheckTip } from '../CheckTip'
import { MySaving } from '../Saving1240'
import { useMySaving } from '../useSaving1240'
import { apOf, policies, splitMine } from '../../lib/saving1240.js'
import { DealButton } from '../SubmitDeal1282'
import { addDays } from '../../lib/clientCheck.js'
import { usePhone } from '../m/phone'
import { thisMonth, usePay } from '../usePay1243'
import { bookTab, dollars, short } from './book.js'
import { Av, Tag } from './bits'
import { ClientDo } from './ClientDo'
import { Opens } from './people'
import { say } from './said'
import { SERVICING } from './switches'
import { Btn, Card, Page, Pick } from './ui'
import { useBook } from './useBook'
import Kept from './Kept'

// P1302 — Clients: the numbers on top are the tabs, and the blue one is the one list below them. A line says who and which carrier, one sentence about where
// it stands, the next payment, what it pays them, and one button when there's something to do. The page behind it (Client.jsx) says the rest, the last 12
// payments too. What was a card on top is a row in Need you: the payments question, and policies to save.
const WORDS = { needs: ['These need you', 'Start at the top'], waiting: ['Not in force yet', 'Nothing for you to do. We tell you when it changes'], force: ['In force', 'Paid and fine'], closed: ['Closed', 'These ended'] }
const NONE = { needs: ['Nobody needs you', 'Every policy is where it should be.'], waiting: ['Nothing is waiting', 'New deals show here until the first payment goes through.'], force: ['Nothing in force yet', 'A policy is here once its first payment goes through.'], closed: ['Nothing closed', 'A policy that ends shows here.'] }
const FIRST = 10
const names = l => (l.length <= 2 ? l.map(r => r.who).join(' and ') : `${l[0].who}, ${l[1].who} and ${l.length - 2} more`)
const has = (r, q) => `${r.name} ${r.phone || ''} ${r.carrier} ${r.product || ''} ${r.number || ''}`.toLowerCase().includes(q)
const whole = n => `$${Math.round(n).toLocaleString('en-US')}`
const many = (n, one, more) => `${n.toLocaleString('en-US')} ${n === 1 ? one : more}`
// One sentence: why it needs them or what it waits for, and in force, since when.
const sentence = r => (r.tab === 'force' ? `In force${r.force.more ? ` ${r.force.more[0].toLowerCase()}${r.force.more.slice(1).replace(/\.$/, '')}` : ''}` : String(r.why || '').replace(`${r.carrier} needs`, 'They need').replace(`${r.carrier} hasn’t`, 'They haven’t').replace(/\.$/, ''))

export default function Clients() {
  const loc = useLocation(), phone = usePhone(), book = useBook(), asks = new URLSearchParams(loc.search), want = asks.get('saving') === '1' ? 'needs' : bookTab(loc.search), save = useSave(), [q, setQ] = useState(''), [full, setFull] = useState(null), [adding, setAdding] = useState(asks.get('add') === '1' && SERVICING)
  const ask = book.checks.length > 0, n = { all: book.rows.length, needs: book.needs.length + (ask ? 1 : 0) + (save.n ? 1 : 0), waiting: book.waiting.length, force: book.force.length, closed: book.closed.length }
  const tab = want !== 'all' ? want : n.needs ? 'needs' : n.waiting ? 'waiting' : 'force', find = q.trim().toLowerCase(), list = book.rows.filter(r => (find ? has(r, find) : r.tab === tab)), rows = full === tab || find ? list : list.slice(0, FIRST), extra = !find && tab === 'needs' ? [save.any && 'save', ask && 'ask'].filter(Boolean) : []
  const [h, line] = find ? [`${list.length || 'Nobody'} ${list.length === 1 ? 'matches' : list.length ? 'match' : 'matches'}`, null] : WORDS[tab], open = book.rows.length - n.closed
  return (
    <Page title="Clients" sub={book.rows.length ? `${many(open, 'policy', 'policies')}. Tap a number to see who’s in it` : 'Everybody you sell a policy to'} className="nw-clients" view={`${tab}|${find ? 'q' : ''}`}
      tools={<>
        <label className="fx-find nw-find"><Search size={17} aria-hidden="true" /><input type="search" aria-label="Find a client" placeholder="Find a client" autoComplete="off" spellCheck={false} value={q} onChange={e => setQ(e.target.value)} /></label>
        {SERVICING && <Btn icon={UserPlus} onClick={() => setAdding(true)}>Add clients</Btn>}
      </>} main={<DealButton className="tp-primary fx-accent nw-b" />}>
      <Numbers book={book} n={n} tab={find ? null : tab} save={save} />
      <Card title={h} sub={line} className="nw-book" data-book={find ? 'find' : tab}>
        {!phone && rows.length > 0 && <div className="nw-cols" aria-hidden="true"><span>Client</span><span>What’s going on</span><span>Next payment</span><span>Pays you</span><span /></div>}
        {(rows.length > 0 || extra.length > 0) && <ul className="nw-rows">
          {save.any && extra.includes('save') && <Opens icon={LifeBuoy} tone={save.n ? 'red' : 'gray'} title={save.title} line={save.line} go={save.go} start={asks.get('saving') === '1'} data-saving="row"><MySaving /></Opens>}
          {rows.map((r, i) => <Policy key={r.id} r={r} blue={tab === 'needs' && !find && i === 0} />)}
          {extra.includes('ask') && <Payments book={book} />}
        </ul>}
        {list.length > rows.length && <button type="button" className="nw-more nw-foot" onClick={() => setFull(tab)} data-book-all>See all {list.length.toLocaleString('en-US')}</button>}
        {!rows.length && !extra.length && <div className="nw-none"><b>{find ? 'Nobody matches' : !book.rows.length ? 'No clients yet' : NONE[tab][0]}</b><p>{find ? 'Try their first name, their phone number or the carrier.' : !book.rows.length ? 'Submit a deal and it shows here.' : NONE[tab][1]}</p></div>}
        {!find && tab === 'force' && <Kept />}
        {!find && n.closed > 0 && ['force', 'closed'].includes(tab) && (tab === 'closed' ? <Link to="/clients?show=force" className="nw-more nw-foot">Back to the ones in force</Link> : <Link to="/clients?show=closed" className="nw-more nw-foot" data-closed>{n.closed} closed</Link>)}
      </Card>
      {SERVICING && <AddClients open={adding} onClose={() => setAdding(false)} />}
    </Page>
  )
}
// Policies to save, and a client their leader offers: one row, and everything about it opens under it.
function useSave() {
  const { data: d } = useMySaving()
  if (!d) return { n: 0, any: false }
  const { now, waiting, ours } = splitMine(d), offers = d.offers?.length || 0, n = now.length + offers
  return { n, any: n + waiting.length + ours.length + (d.away?.length || 0) > 0, go: now.length ? (now.length === 1 ? 'Save it' : 'Save them') : 'See it', title: now.length ? `${policies(now.length)} ${now.length === 1 ? 'needs' : 'need'} saving` : offers ? 'Your leader is offering you a client' : 'Policies that needed saving', line: now.length ? `${dollars(apOf(now)).replace('.00', '')} AP${offers ? ', and an offer from your leader' : ''}` : offers ? 'Take it or pass' : 'Nothing for you right now' }
}

// The four numbers. What they were paid this month is the Pay page's own number, so the two never differ.
function Numbers({ book, n, tab, save }) {
  const got = usePay(thisMonth()).data, pay = got && (book.rows.length ? got : { sums: { paid: 0, expected: 0 } }), off = book.needs.filter(r => r.missed).length, a = book.force.concat(book.needs.filter(r => r.force.on)).reduce((t, r) => t + r.monthly, 0), first = book.waiting.map(r => r.first).filter(Boolean).sort(), sum = pay ? pay.sums.paid + pay.sums.expected : 0, to = k => ({ on: tab === k, to: `/clients?show=${k}`, 'data-stand-of': k })
  return (
    <div className={`nw-stats is-${pay ? 4 : 3}`} role="group" aria-label="Your clients in numbers" data-pieces="">
      <Pick color="red" title="Need you" fig={n.needs} small={off ? `${many(off, 'payment', 'payments')} didn’t go through` : save.n ? 'Some need saving' : n.needs ? 'Start at the top' : 'Nothing right now'} {...to('needs')} />
      <Pick color="blue" title="Not in force yet" fig={n.waiting} small={first.length ? `First payment ${short(first[0])}` : n.waiting ? 'Waiting on the carrier' : 'Nothing waiting'} {...to('waiting')} />
      <Pick color="green" title="In force" fig={n.force} small={`${whole(a)} a month in premium`} {...to('force')} />
      {pay && <Pick away title="Pays you this month" fig={whole(sum)} small={pay.sums.paid > 0 ? (pay.sums.expected > 0 ? `${whole(pay.sums.paid)} is in` : 'All of it is in') : 'What we expect'} to="/pay" data-paid-month />}
    </div>
  )
}

function Policy({ r, blue }) {
  const next = r.next.on ? short(r.next.on) : r.next.none ? '' : 'No date yet', pay = r.pays.amt ? dollars(r.pays.amt) : '', word = sentence(r)
  return (
    <li className="nw-row nw-pol" data-client={r.id} data-stand={r.tab}>
      <Link to={r.to} className="nw-cover" aria-label={`Open ${r.name}. ${word}`} />
      <Av name={r.name} color={r.color} />
      <span className="nw-row-t"><b>{r.name}</b><small>{r.carrier}</small></span>
      <span className="nw-pol-s"><Tag color={r.color}>{word}</Tag></span>
      <span className="nw-num">{next}{r.next.amt > 0 && <small>{dollars(r.next.amt)}</small>}</span>
      <span className="nw-num is-pay">{pay}{r.pays.paid && <small>Paid</small>}</span>
      <span className="nw-pol-do"><ClientDo r={r} blue={blue} />{r.tab !== 'needs' && <ChevronRight size={18} className="nw-chev" aria-hidden="true" />}</span>
    </li>
  )
}

// The monthly question, once for everybody: which of these payments didn't go through? One tap when they all did.
export function Payments({ book }) {
  const [open, setOpen] = useState(false), [ticked, setTicked] = useState([]), [busy, setBusy] = useState(false), { answerChecks } = useSampleActions(), note = useNote()
  const rows = book.checks, off = ticked.filter(id => rows.some(r => r.id === id)), days = [...new Set(rows.map(r => r.check.draft))].sort(), one = rows.length === 1
  const save = async () => {
    setBusy(true)
    for (const draft of days) { const l = rows.filter(r => r.check.draft === draft); await answerChecks({ yes: l.filter(r => !off.includes(r.id)).map(r => r.id), no: off.filter(id => l.some(r => r.id === id)), draft }) }
    for (const id of off) say(id, { missed: { due: rows.find(r => r.id === id).check.draft, until: addDays(rows.find(r => r.id === id).check.draft, 31) } })
    setBusy(false); setOpen(false); setTicked([])
    note(off.length ? `Saved. ${off.length} ${off.length === 1 ? 'needs' : 'need'} a call from you` : 'Saved')
  }
  return (
    <li className="nw-row nw-asks" data-payments>
      <span className="tp-av nl-yellow" aria-hidden="true">{rows.length}</span>
      <span className="nw-row-t"><b>{one ? `Did ${rows[0].who}’s ${short(days[0])} payment go through?` : 'Did these payments go through?'}</b><small>{one ? dollars(rows[0].monthly) : `${names(rows)}, due ${short(days[0])}${days.length > 1 ? ` to ${short(days.at(-1))}` : ''}`}</small></span>
      <span className="nw-row-e"><Btn icon={Check} disabled={busy} onClick={save} data-pay-yes>{one ? 'Yes' : 'All of them'}</Btn><Btn onClick={() => setOpen(true)} data-pay-some>{one ? 'No' : 'Not all'}</Btn></span>
      <Drawer open={open} onClose={() => setOpen(false)} title="Which ones didn’t go through?" sub="Tick them. The rest are saved as paid."
        footer={<Btn blue disabled={busy} onClick={save} data-pay-save>{off.length ? `Save: ${off.length} didn’t` : 'Save: they all did'}</Btn>}>
        <ul className="nw-rows nw-ticks">{rows.map(r => (
          <li key={r.id}><label className="nw-tick"><input type="checkbox" checked={off.includes(r.id)} onChange={() => setTicked(t => (t.includes(r.id) ? t.filter(x => x !== r.id) : [...t, r.id]))} />
            <span className="tp-grow"><b>{r.name}</b><small>{r.carrier} · {short(r.check.draft)}</small></span><b className="tp-money">{dollars(r.monthly)}</b></label></li>))}</ul>
        {SERVICING && <CheckTip drafts={days} to="/settings?tab=email" />}
      </Drawer>
    </li>
  )
}
