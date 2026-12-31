import { useState } from 'react'
import { Navigate, useLocation } from 'react-router-dom'
import { Check, ChevronRight, Search, UserPlus } from 'lucide-react'
import { Link } from 'react-router-dom'
import { useSampleActions } from '../data'
import { Avatar, Chip, Drawer, useNote } from '../kit'
import { AddClients } from '../AddClients891'
import { CheckTip } from '../CheckTip'
import { MySaving } from '../Saving1240'
import { DealButton } from '../SubmitDeal1282'
import { addDays } from '../../lib/clientCheck.js'
import { usePhone } from '../m/phone'
import { BOOK_TABS, bookTab, dollars, short } from './book.js'
import { say } from './said'
import { SERVICING } from './switches'
import { Btn, Card, Page, Tabs } from './ui'
import { useBook } from './useBook'
import Kept from './Kept'

// P1293 — Clients: every policy they sold in one list, the deals they just submitted too. A line says where it stands, when the next payment
// is and what it pays them; the page behind it (Client.jsx) says the rest. The payments question is one card, not a box and a button on
// every card. Old policies to cancel are a line on the person they belong to, not a list of their own.
const GROUPS = [['needs', 'Needs you'], ['waiting', 'Not in force yet'], ['force', 'In force']]
const FIRST = 8
const names = l => (l.length <= 2 ? l.map(r => r.who).join(' and ') : `${l[0].who}, ${l[1].who} and ${l.length - 2} more`)
const has = (r, q) => `${r.name} ${r.phone || ''} ${r.carrier} ${r.product || ''} ${r.number || ''}`.toLowerCase().includes(q)

export default function Clients() {
  const loc = useLocation(), phone = usePhone(), book = useBook(), tab = bookTab(loc.search), [q, setQ] = useState(''), [adding, setAdding] = useState(new URLSearchParams(loc.search).get('add') === '1' && SERVICING)
  const ask = book.checks.length > 0, n = { all: book.rows.length - book.closed.length, needs: book.needs.length + (ask ? 1 : 0), waiting: book.waiting.length, force: book.force.length, closed: book.closed.length }
  const find = q.trim().toLowerCase(), rows = book.rows.filter(r => (find ? has(r, find) : tab === 'all' ? r.tab !== 'closed' : r.tab === tab))
  if (new URLSearchParams(loc.search).get('saving') === '1') return <Navigate to="/clients?show=needs" replace />   // today's link to the ones to save
  const empty = { needs: ['Nobody needs you', 'Every policy is where it should be.'], waiting: ['Nothing is waiting', 'New deals show here until the first payment goes through.'], closed: ['Nothing closed', 'A policy that ends shows here.'] }[tab] || ['No clients yet', 'Submit a deal and it shows here.']
  return (
    <Page title="Clients" className="nw-clients"
      tools={<>
        <label className="fx-find nw-find"><Search size={16} aria-hidden="true" /><input type="search" aria-label="Find a client" placeholder="Find a client" autoComplete="off" spellCheck={false} value={q} onChange={e => setQ(e.target.value)} /></label>
        {SERVICING && <Btn icon={UserPlus} onClick={() => setAdding(true)}>Add clients</Btn>}
      </>} main={<DealButton className="tp-primary fx-accent nw-b" />}>
      <Tabs label="Clients" value={tab} items={BOOK_TABS.map(t => ({ ...t, n: n[t.key] || null, to: t.key === 'all' ? '/clients' : `/clients?show=${t.key}` }))} />
      {!find && ['all', 'needs'].includes(tab) && <MySaving />}
      <Card className="nw-book" aria-label="Your clients">
        {!phone && rows.length > 0 && <div className="nw-cols" aria-hidden="true"><span>Client</span><span>Where it stands</span><span>Next payment</span><span>What it pays you</span></div>}
        {find || tab !== 'all'
          ? <ul className="nw-rows">{tab === 'needs' && !find && ask && <Payments book={book} />}{rows.map(r => <Policy key={r.id} r={r} chip={!!find} />)}</ul>
          : GROUPS.map(([k, title]) => {
            const list = rows.filter(r => r.tab === k), extra = k === 'needs' && ask
            return (list.length > 0 || extra) && (
              <section key={k} className="nw-group" aria-label={title}>
                <h3 className="nw-kick">{title}<b>{n[k]}</b></h3>
                <ul className="nw-rows">{list.slice(0, k === 'force' ? FIRST : 99).map(r => <Policy key={r.id} r={r} />)}{extra && <Payments book={book} />}</ul>
                {k === 'force' && list.length > FIRST && <Link to="/clients?show=force" className="nw-more nw-all-link">See all {list.length}</Link>}
              </section>)
          })}
        {!find && tab === 'all' && rows.length > 0 && <Kept />}
        {!rows.length && !(tab === 'needs' && ask && !find) && <div className="nw-none"><b>{find ? 'Nobody matches' : empty[0]}</b><p>{find ? 'Try their first name, their phone number or the carrier.' : empty[1]}</p></div>}
      </Card>
      {SERVICING && <AddClients open={adding} onClose={() => setAdding(false)} />}
    </Page>
  )
}

const TONE = { needs: 'warn', waiting: 'blue', force: 'green', closed: 'mute' }
// chip = the one word for where it stands: only while finding, where the list has no headings that say it.
function Policy({ r, chip = false }) {
  const next = r.next.on ? short(r.next.on) : r.next.none ? '' : 'No date yet', pay = r.pays.amt ? dollars(r.pays.amt) : '', what = [r.carrier, r.product].filter(Boolean).join(' · ')
  return (
    <li className="nw-row nw-pol" data-client={r.id} data-stand={r.tab}>
      <Link to={r.to} className="nw-cover" aria-label={`Open ${r.name}`} />
      <Avatar name={r.name} tone={TONE[r.tab]} />
      <span className="nw-row-t"><b>{r.name}</b><small className="is-what">{what}</small><small className="is-why">{r.why || (r.next.on ? `Next payment ${next}` : what)}</small></span>
      <span className={`nw-pol-s${r.tab === 'needs' ? ' is-needs' : ''}`}>{chip && <Chip tone={r.tone}>{r.label}</Chip>}<small>{r.why || (chip ? '' : (r.force.more || r.force.line).replace(/\.$/, ''))}</small></span>
      <span className="nw-pol-n">{r.next.late ? <b className="is-late">{next}</b> : <b>{next}</b>}{r.next.amt > 0 && <small className="tp-money">{dollars(r.next.amt)}</small>}</span>
      <span className="nw-pol-p">{pay ? <b className="tp-money">{pay}</b> : null}{pay && <small>{r.pays.paid ? 'Paid' : r.pays.late ? 'Not in yet' : r.pays.on ? short(r.pays.on) : 'Once approved'}</small>}</span>
      <ChevronRight size={17} className="nw-go-i" aria-hidden="true" />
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
      <span className="tp-av nw-qn" aria-hidden="true">{rows.length}</span>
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
