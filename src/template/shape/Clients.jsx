import { useState } from 'react'
import { Link, Navigate, useLocation } from 'react-router-dom'
import { Check, Search, UserPlus } from 'lucide-react'
import { useSampleActions } from '../data'
import { Drawer, useNote } from '../kit'
import { AddClients } from '../AddClients891'
import { CheckTip } from '../CheckTip'
import { MySaving } from '../Saving1240'
import { DealButton } from '../SubmitDeal1282'
import { addDays } from '../../lib/clientCheck.js'
import { usePhone } from '../m/phone'
import { thisMonth, usePay } from '../usePay1243'
import { bookTab, dollars, last12, short } from './book.js'
import { Av, Dot, Months, Tag } from './bits'
import { say } from './said'
import { SERVICING } from './switches'
import { Btn, Card, Page, Stat } from './ui'
import { useBook } from './useBook'
import Kept from './Kept'

// P1296 — Clients: every policy they sold in one list, the deals they just submitted too. The four numbers on top are also how to see only those.
// A line says where it stands, the last 12 payments, the next one and what it pays them; the page behind it (Client.jsx) says the rest. The
// payments question is one line, and an old policy to cancel is on the person it belongs to.
const GROUPS = [['needs', 'Needs you', 'red'], ['waiting', 'Not in force yet', 'yellow'], ['force', 'In force', 'green'], ['closed', 'Closed', 'gray']]
const FIRST = 8
const names = l => (l.length <= 2 ? l.map(r => r.who).join(' and ') : `${l[0].who}, ${l[1].who} and ${l.length - 2} more`)
const has = (r, q) => `${r.name} ${r.phone || ''} ${r.carrier} ${r.product || ''} ${r.number || ''}`.toLowerCase().includes(q)
const whole = n => `$${Math.round(n).toLocaleString('en-US')}`

export default function Clients() {
  const loc = useLocation(), phone = usePhone(), book = useBook(), tab = bookTab(loc.search), [q, setQ] = useState(''), [adding, setAdding] = useState(new URLSearchParams(loc.search).get('add') === '1' && SERVICING)
  const ask = book.checks.length > 0, n = { all: book.rows.length - book.closed.length, needs: book.needs.length + (ask ? 1 : 0), waiting: book.waiting.length, force: book.force.length, closed: book.closed.length }
  const find = q.trim().toLowerCase(), rows = book.rows.filter(r => (find ? has(r, find) : tab === 'all' ? r.tab !== 'closed' : r.tab === tab)), group = GROUPS.find(g => g[0] === tab)
  if (new URLSearchParams(loc.search).get('saving') === '1') return <Navigate to="/clients?show=needs" replace />   // today's link to the ones to save
  const empty = { needs: ['Nobody needs you', 'Every policy is where it should be.'], waiting: ['Nothing is waiting', 'New deals show here until the first payment goes through.'], closed: ['Nothing closed', 'A policy that ends shows here.'] }[tab] || ['No clients yet', 'Submit a deal and it shows here.']
  return (
    <Page title="Clients" n={`${n.all} ${n.all === 1 ? 'policy' : 'policies'}`} className="nw-clients"
      tools={<>
        <label className="fx-find nw-find"><Search size={16} aria-hidden="true" /><input type="search" aria-label="Find a client" placeholder="Find a client" autoComplete="off" spellCheck={false} value={q} onChange={e => setQ(e.target.value)} /></label>
        {SERVICING && <Btn icon={UserPlus} onClick={() => setAdding(true)}>Add clients</Btn>}
      </>} main={<DealButton className="tp-primary fx-accent nw-b" />}>
      <Numbers book={book} n={n} tab={tab} />
      {!find && ['all', 'needs'].includes(tab) && <MySaving />}
      <Card className="nw-book" aria-label="Your clients">
        {(find || tab !== 'all') && <div className="nw-only"><h2>{find ? 'Who matches' : group[1]}<span className="nw-mini">{find ? rows.length : n[tab]}</span></h2>{!find && <Link to="/clients" className="nw-more" data-everybody>Show everybody</Link>}</div>}
        {!phone && rows.length > 0 && <div className="nw-cols" aria-hidden="true"><span>Client</span><span>Where it stands</span><span>Last 12 payments</span><span>Next payment</span><span>Pays you</span></div>}
        {find || tab !== 'all'
          ? <ul className="nw-rows">{tab === 'needs' && !find && ask && <Payments book={book} />}{rows.map(r => <Policy key={r.id} r={r} today={book.today} />)}</ul>
          : GROUPS.map(([k, title, color]) => {
            const list = rows.filter(r => r.tab === k), extra = k === 'needs' && ask
            return (list.length > 0 || extra) && (
              <section key={k} className="nw-group" aria-label={title}>
                <h3 className="nw-kick"><Dot color={color} />{title}<b>{n[k]}</b></h3>
                <ul className="nw-rows">{list.slice(0, k === 'force' ? FIRST : 99).map(r => <Policy key={r.id} r={r} today={book.today} />)}{extra && <Payments book={book} />}</ul>
                {k === 'force' && list.length > FIRST && <Link to="/clients?show=force" className="nw-more nw-all-link">See all {list.length}</Link>}
              </section>)
          })}
        {!find && tab === 'all' && n.closed > 0 && <Link to="/clients?show=closed" className="nw-more nw-all-link" data-closed>{n.closed} closed</Link>}
        {!find && tab === 'all' && rows.length > 0 && <Kept />}
        {!rows.length && !(tab === 'needs' && ask && !find) && <div className="nw-none"><b>{find ? 'Nobody matches' : empty[0]}</b><p>{find ? 'Try their first name, their phone number or the carrier.' : empty[1]}</p></div>}
      </Card>
      {SERVICING && <AddClients open={adding} onClose={() => setAdding(false)} />}
    </Page>
  )
}

// The four numbers. What they were paid this month is the Pay page's own number, so the two never differ.
function Numbers({ book, n, tab }) {
  const got = usePay(thisMonth()).data, pay = got && (book.rows.length ? got : { sums: { paid: 0, expected: 0 } }), off = book.needs.filter(r => r.missed).length, a = book.force.concat(book.needs.filter(r => r.force.on)).reduce((t, r) => t + r.monthly, 0), first = book.waiting.map(r => r.first).filter(Boolean).sort(), to = k => ({ to: tab === k ? '/clients' : `/clients?show=${k}`, 'aria-current': tab === k ? 'true' : undefined, 'data-stand-of': k })
  return (
    <div className={`nw-stats is-4${pay ? '' : ' is-3'}`} aria-label="Your clients in numbers">
      <Stat color="red" title="Needs you" fig={n.needs} small={off ? `${off} ${off === 1 ? 'payment' : 'payments'} didn’t go through` : n.needs ? 'on top of the list' : 'nothing right now'} className="is-half" {...to('needs')} />
      <Stat color="yellow" title="Not in force yet" fig={n.waiting} small={first.length ? `first payment ${short(first[0])}` : 'nothing waiting'} {...to('waiting')} />
      <Stat color="green" title="In force" fig={n.force} small={`${whole(a)} a month in premium`} {...to('force')} />
      {pay && <Stat color={pay.sums.paid > 0 || !(pay.sums.expected > 0) ? 'green' : 'blue'} title={pay.sums.paid > 0 || !(pay.sums.expected > 0) ? 'Paid you this month' : 'Expected this month'} fig={whole(pay.sums.paid > 0 ? pay.sums.paid : pay.sums.expected)} small={pay.sums.paid > 0 && pay.sums.expected > 0 ? `${whole(pay.sums.expected)} more expected` : pay.sums.paid > 0 ? 'nothing more expected' : 'an estimate'} to="/pay" data-paid-month />}
    </div>
  )
}

function Policy({ r, today }) {
  const next = r.next.on ? short(r.next.on) : r.next.none ? '' : 'No date yet', pay = r.pays.amt ? dollars(r.pays.amt) : '', word = r.tab === 'force' ? 'All good' : r.why, small = r.pays.paid ? 'paid' : r.pays.late ? 'not in yet' : r.pays.on ? short(r.pays.on) : 'once approved'
  return (
    <li className="nw-row nw-pol" data-client={r.id} data-stand={r.tab}>
      <Link to={r.to} className="nw-cover" aria-label={`Open ${r.name}. ${word}`} />
      <Av name={r.name} color={r.color} />
      <span className="nw-row-t"><b>{r.name}</b><small>{[r.carrier, r.product?.toLowerCase()].filter(Boolean).join(', ')}</small></span>
      <span className="nw-pol-s"><Tag color={r.color}>{word}</Tag></span>
      <Months list={last12(r, today)} />
      <span className="nw-num">{next}{r.next.amt > 0 && <small>{dollars(r.next.amt)}</small>}</span>
      <span className="nw-num is-pay">{pay}{pay && <small>{small}</small>}</span>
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
      <span className="nw-row-t"><b>{one ? `Did ${rows[0].who}’s ${short(days[0])} payment go through?` : 'Did these payments go through?'}</b><small>{one ? dollars(rows[0].monthly) : `${names(rows)} · due ${short(days[0])}${days.length > 1 ? ` to ${short(days.at(-1))}` : ''}`}</small></span>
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
