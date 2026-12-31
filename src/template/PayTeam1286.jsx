import { useState } from 'react'
import { ChevronDown, ChevronLeft, ChevronRight } from 'lucide-react'
import { Seg } from './kit'
import { Select } from './Select'
import { LogoWait } from '../components/shared/Loader'
import { PageError } from '../components/shared/PageError'
import { deals, farMonth, firstOf, monthWord, shiftMonth, whole } from '../lib/pay1243.js'
import { levelOf, notIn, paidOf, pickList, rowWord, splitTeam } from '../lib/payTeam1286.js'
import './payTeam1286.css'

// P1286 — Team, next to Mine, on the Pay page. Only for our Team Leaders and the owner: my_pay says who. Everybody for one month, most submitted first; tap a row
// or pick a name and it's that agent's own page (Pay1243.jsx), read only. The server sends only what a leader may see, so nothing is hidden here.

export function MonthNav({ month, today, onMonth, children }) {
  const far = farMonth(month, today)
  return (
    <div className="p43-nav">
      <button type="button" className="p43-arrow" aria-label="Month before" disabled={far.first} onClick={() => onMonth(shiftMonth(month, -1))}><ChevronLeft size={20} aria-hidden="true" /></button>
      <h2 aria-live="polite">{monthWord(month)}</h2>
      <button type="button" className="p43-arrow" aria-label="Month after" disabled={far.last} onClick={() => onMonth(shiftMonth(month, 1))}><ChevronRight size={20} aria-hidden="true" /></button>
      {month !== firstOf(today) && <button type="button" className="tp-btn ov-ghost p43-now" onClick={() => onMonth(firstOf(today))}>This month</button>}
      {children}
    </div>
  )
}

// who: null = their own, 'team' = everybody, else the person's id
export function PayTop({ who, people, onWho }) {
  const one = who && who !== 'team', list = pickList(people)
  return (
    <div className="p86-top" data-pay-who={who || 'me'}>
      <Seg label="Whose pay" value={who ? 'team' : 'mine'} onChange={k => onWho(k === 'team' ? 'team' : null)} options={[{ key: 'mine', label: 'Mine' }, { key: 'team', label: 'Team' }]} />
      {who && <div className="p86-who">
        {one && <button type="button" className="p86-back" onClick={() => onWho('team')} data-pay-back><ChevronLeft size={16} aria-hidden="true" />Everyone</button>}
        <Select className="p86-pick" label="Agent" value={who} search placeholder="Pick an agent" onChange={id => id !== who && onWho(id)} options={list} />
      </div>}
    </div>
  )
}

export function Everyone({ s, held, month, onMonth, onWho }) {
  const cur = s.data?.month === month ? s.data : null, d = cur || held, [all, setAll] = useState(false)
  if (!d) return s.error ? <PageError part onRetry={s.reload} /> : <LogoWait h={320} onRetry={s.reload} />
  const { on, rest } = splitTeam(cur?.people), sold = on.reduce((n, p) => n + Number(p.sold), 0), some = on.filter(p => p.deals > 0).length, mon = monthWord(month).split(' ')[0], lost = !cur && !!s.error, open = all || on.length === 0
  return <>
    <section className="fx-tile p43-top p86-month" aria-busy={!cur || undefined}>
      <MonthNav month={month} today={d.today} onMonth={onMonth} />
      {lost ? <div className="p43-lost" role="alert"><p><b>We couldn’t load {monthWord(month)}.</b> Check your connection and try again.</p><button type="button" className="tp-primary fx-accent" onClick={s.reload}>Try again</button></div>
        : <p className="p86-sum" data-pay-team-sold={cur ? sold.toFixed(2) : undefined}>{!cur ? 'Loading that month' : some ? <><b className="tp-money">{whole(sold)}</b> AP submitted by {deals(some, 'agent', 'agents')}.</> : `Nobody submitted a deal in ${mon}${month === firstOf(d.today) ? ' yet' : ''}.`}</p>}
      {cur && !d.real && <p className="p43-more" data-pay-team-real="off">What Eterna really paid isn’t shown to the team yet. Paid is only what agents marked themselves.</p>}
    </section>
    {cur && <section className="fx-tile p86-list" aria-label={`Everyone’s pay, ${monthWord(month)}`} data-pay-team={cur.people.length}>
      {on.length > 0 && <>
        <div className="p86-h" aria-hidden="true"><span>Agent</span><span>Comp level</span><span>Submitted</span><span>Expected <em>estimate</em></span><span>Paid</span><i /></div>
        <ul>{on.map(p => <Row key={p.id} p={p} onWho={onWho} />)}</ul>
        {on.some(p => !paidOf(p)) && <p className="p43-more p86-dash">A dash under Paid: what Eterna paid them isn’t here yet.</p>}
      </>}
      {rest.length > 0 && <>
        <button type="button" className="p43-fold is-head" aria-expanded={open} disabled={on.length === 0} onClick={() => setAll(o => !o)} data-pay-rest={rest.length}>{on.length ? `Nothing in ${mon} (${rest.length})` : `Everyone (${rest.length})`}{on.length > 0 && <ChevronDown size={16} aria-hidden="true" />}</button>
        {open && <ul className="is-rest">{rest.map(p => <Quiet key={p.id} p={p} onWho={onWho} />)}</ul>}
      </>}
      {cur.people.length === 0 && <p className="p43-more">Nobody is on the team yet.</p>}
    </section>}
  </>
}
const Level = ({ p }) => { const l = levelOf(p); return <span className="p86-lvl">{l ? <><b>{l.n}</b>{l.on && <small>{l.on}</small>}</> : <small>No level yet</small>}</span> }
function Row({ p, onWho }) {
  const paid = paidOf(p), out = notIn(p)
  return (
    <li><button type="button" className="p86-row" onClick={() => onWho(p.id)} aria-label={rowWord(p)} data-pay-row={p.id}>
      <span className="p86-name"><b>{p.name}</b></span><Level p={p} />
      <span className="p86-n"><i>Submitted</i><b className="tp-money">{whole(p.sold)}</b></span>
      <span className="p86-n"><i>Expected</i><b className="tp-money">{whole(p.expected)}</b>{out && <small>{out}</small>}</span>
      <span className={`p86-n${p.paid < 0 ? ' is-back' : ''}`}><i>Paid</i><b className="tp-money">{paid || '—'}</b></span>
      <ChevronRight size={18} aria-hidden="true" />
    </button></li>
  )
}
const Quiet = ({ p, onWho }) => <li><button type="button" className="p86-row is-quiet" onClick={() => onWho(p.id)} aria-label={`${p.name}. ${p.level ? `Comp level ${p.level}` : 'No comp level yet'}.`} data-pay-row={p.id}><span className="p86-name"><b>{p.name}</b></span><Level p={p} /><ChevronRight size={18} aria-hidden="true" /></button></li>
