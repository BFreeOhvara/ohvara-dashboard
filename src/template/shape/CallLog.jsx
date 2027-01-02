import { useEffect, useMemo, useState } from 'react'
import { Navigate, useLocation, useNavigate } from 'react-router-dom'
import { ChartColumn, PhoneCall, Plus, Search, Zap } from 'lucide-react'
import { callForLabel, digits, missing, nameOfSheet, typeLabel, working } from '../../lib/callSheet1241.js'
import { EternaCalls } from '../Eterna1237'
import { Drawer, PillTabs } from '../kit'
import { formatPhone } from '../phoneMask'
import { timeLabel } from '../leadLifecycle'
import { useCallSheets } from '../useCallSheet1241'
import { CALLS, READ_AT } from './agency.js'
import { Av, Dot, Tag } from './bits'
import { short } from './book.js'
import { useInAgency } from './useAgency'
import { Select } from '../Select'
import { Btn, Card, Page, Pick } from './ui'

// P1296 — Call log: everyone they've talked to (their call sheets, P1241), what came of it, and which leads turn into sales. It was a panel behind
// a button on Leads. The sheet itself opens like it always did. Beside it today's calls, taken and left.
const HOW = [['open', 'Not finished', 'yellow'], ['back', 'Call back', 'blue'], ['sold', 'Sold', 'green'], ['no', 'Not interested', 'gray']]
const howOf = s => (s.status === 'sold' ? 'sold' : s.status === 'not_sold' ? (s.next_at ? 'back' : 'no') : 'open')
const money = n => `$${Math.round(n || 0).toLocaleString('en-US')}`, iso = t => new Date(t).toLocaleDateString('en-CA', { timeZone: 'America/Chicago' })
const when = t => (iso(t) === iso(Date.now()) ? new Date(t).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', timeZone: 'America/Chicago' }) : short(iso(t)))

export default function CallLog() {
  const { on, ready, store, sheets } = useCallSheets(), inside = useInAgency(), { search } = useLocation(), go = useNavigate(), asked = new URLSearchParams(search).get('show'), show = HOW.some(h => h[0] === asked) ? asked : null, [q, setQ] = useState(''), [more, setMore] = useState(new URLSearchParams(search).get('calls') === '1' ? 'today' : null)
  const rows = useMemo(() => Object.values(sheets).sort((a, b) => (a.status !== 'open') - (b.status !== 'open') || String(b.updated_at).localeCompare(String(a.updated_at))), [sheets])
  if (!on && ready) return <Navigate to="/outreach" replace />
  const find = q.trim().toLowerCase(), num = q.replace(/\D/g, ''), n = k => rows.filter(s => howOf(s) === k).length, sum = rows.filter(s => s.status === 'sold').reduce((t, s) => t + (Number(s.sale?.ap) || 0), 0)
  const list = rows.filter(s => (find ? nameOfSheet(s).toLowerCase().includes(find) || (num.length > 2 && digits(s.info?.phone).includes(num)) : !show || howOf(s) === show)), nextBack = rows.filter(s => howOf(s) === 'back').map(s => s.next_at).sort()[0]
  const small = { open: n('open') ? 'finish them while you remember' : 'all of them are done', back: nextBack ? `next ${short(iso(nextBack))}` : 'nobody waiting', sold: `${money(sum)} AP`, no: 'or got their answer' }
  return (
    <Page title="Call log" n={`${rows.length} ${rows.length === 1 ? 'person' : 'people'}`} back={{ to: '/outreach', label: 'Outreach' }} className="nw-log"
      tools={<>
        <label className="fx-find nw-find"><Search size={16} aria-hidden="true" /><input type="search" aria-label="Find someone you talked to" placeholder="Name or phone" autoComplete="off" spellCheck={false} value={q} onChange={e => setQ(e.target.value)} /></label>
        <Btn icon={Zap} onClick={() => store.quickly()} data-quick-log>Quick log</Btn>
      </>} main={<Btn blue icon={Plus} onClick={() => store.open({ came: 'new' })} data-new-call>New call sheet</Btn>}>
      <div className="nw-stats is-4" aria-label="Your calls in numbers">{HOW.map(([k, title, color]) => <Pick key={k} on={show === k && !find} color={color} title={title} fig={n(k)} small={small[k]} to={show === k ? '/calls' : `/calls?show=${k}`} data-how={k} />)}</div>
      <Card aria-label="Everyone you’ve talked to">
            {show && !find && <div className="nw-only"><h2>{HOW.find(h => h[0] === show)[1]}<span className="nw-mini">{list.length}</span></h2><Btn onClick={() => go('/calls')}>Show everybody</Btn></div>}
            {list.length > 0 && <div className="nw-cols" aria-hidden="true"><span>Who</span><span>What it was about</span><span>How it ended</span><span>Last call</span></div>}
            {list.length ? <ul className="nw-rows">{list.map(s => <Line key={s.id} s={s} onOpen={() => store.open({ id: s.id })} />)}</ul>
              : <div className="nw-none"><b>{find ? 'Nobody by that name or number' : show ? 'Nobody here' : 'No calls yet'}</b><p>{find || show ? 'Everybody you talked to is one tap away.' : 'Start a call sheet when you’re on the phone and fill it in as you talk.'}</p></div>}
        <div className="nw-foot nw-foot-b"><Btn icon={ChartColumn} aria-haspopup="dialog" onClick={() => setMore('works')} data-log-more="works">What’s working</Btn>{inside && <Btn icon={PhoneCall} aria-haspopup="dialog" onClick={() => setMore('today')} data-log-more="today">Calls today</Btn>}</div>
      </Card>
      <Drawer open={more === 'works'} onClose={() => setMore(null)} title="What’s working" sub="Which leads turn into sales"><Working store={store} /></Drawer>
      {inside && <Drawer open={more === 'today'} onClose={() => setMore(null)} title="Calls today" sub={`Updated ${timeLabel(READ_AT)}`}><Today /></Drawer>}
    </Page>
  )
}

function Line({ s, onOpen }) {
  const how = howOf(s), [, word, color] = HOW.find(h => h[0] === how), left = missing(s).length, name = nameOfSheet(s), about = [s.info?.call_for ? callForLabel(s.info.call_for) : typeLabel(s.info?.lead_type), s.log?.length > 1 ? `${s.log.length} calls` : null].filter(Boolean).join(', ')
  const said = how === 'sold' ? (s.sale?.approved ? word : 'Sold, not approved yet') : how === 'back' ? `Call back ${short(iso(s.next_at))}` : how === 'no' ? s.reason || word : s.full && left ? `${left} to go` : word
  return (
    <li className="nw-row nw-logged" data-sheet={s.id} data-how={how}>
      <button type="button" className="nw-cover tp-bare" aria-label={`Open the call sheet of ${name}. ${said}`} onClick={onOpen} />
      <Av name={name} color={color} />
      <span className="nw-row-t"><b>{name}</b><small>{formatPhone(s.info?.phone)}</small></span>
      <span className="nw-why">{about}{how === 'sold' && <small>{money(s.sale?.ap)} AP, {s.sale?.carrier}</small>}{how === 'back' && s.reason && <small>{s.reason}</small>}</span>
      <span className="nw-pol-s"><Tag color={color}>{said}</Tag></span>
      <span className="nw-num">{when(s.updated_at)}</span>
    </li>
  )
}

// Which leads turn into sales. Under ten talks there's no rate: it would be luck.
const BY = [['lead_type', 'Lead type'], ['source', 'Source'], ['call_for', 'Reason']], FAR = [['30', '30 days'], ['90', '90 days'], ['365', 'Year']]
function Working({ store }) {
  const [days, setDays] = useState('90'), [by, setBy] = useState('lead_type'), [r, setR] = useState(null), [bad, setBad] = useState(false)
  useEffect(() => { let on = true; store?.stats(Number(days)).then(x => { if (on) { setR(x); setBad(false) } }, () => on && setBad(true)); return () => { on = false } }, [store, days])
  const rows = working(r?.rows || [], by), top = Math.max(1, ...rows.map(x => x.ap)), seg = (label, l, v, f) => <PillTabs label={label} className="nw-tabs" itemClass="nw-tabi" value={v} onChange={f} items={l.map(([key, w]) => ({ key, label: w }))} />
  return (
    <section className="nw-works" aria-label="What’s working" data-working>
      <div className="nw-works-h">{seg('Group by', BY, by, setBy)}<Select className="nw-sel" label="How far back" search={false} value={days} onChange={setDays} options={FAR.map(([value, label]) => ({ value, label }))} /></div>
      {bad ? <p className="nw-quiet">Couldn’t load this. Check your internet and open it again.</p> : !rows.length ? <p className="nw-quiet">{r ? 'Once you talk to people, this shows which leads turn into sales.' : 'Loading'}</p>
        : <table><thead><tr><th scope="col">{BY.find(b => b[0] === by)[1]}</th><th scope="col">Talked to</th><th scope="col">Sold</th><th scope="col">Rate</th><th scope="col">AP</th></tr></thead><tbody>{rows.map(x => <tr key={x.key || 'none'}><th scope="row">{x.label}<i aria-hidden="true"><i style={{ width: `${Math.max(2, (x.ap / top) * 100)}%` }} /></i></th><td>{x.talked}</td><td>{x.sales}</td><td>{x.rate == null ? <small>too few</small> : `${x.rate}%`}</td><td>{money(x.ap)}</td></tr>)}</tbody></table>}
    </section>
  )
}

// Calls taken and left today, one by one; the last two weeks behind it. ?calls=1 on any page's old link lands here open.
function Today() {
  const [open, setOpen] = useState(new URLSearchParams(useLocation().search).get('calls') === '1'), all = CALLS.taken + CALLS.left
  return (
    <section aria-label="Today’s calls" data-calls-today>
        <div className="nw-left"><b>{CALLS.taken}</b><span>taken, {CALLS.left} left</span></div>
        <div className="nw-pips" aria-hidden="true">{Array.from({ length: all }, (_, i) => <i key={i} className={i < CALLS.taken ? 'is-on' : ''} />)}</div>
        <ul className="nw-rows">{CALLS.today.map(c => <li key={c.at} className="nw-row nw-took"><Dot color={/sold|submitted/i.test(c.how) ? 'green' : /back|follow/i.test(c.how) ? 'yellow' : 'gray'} /><span className="nw-row-t"><b>{c.how}</b><small>{c.st}, {c.min} min</small></span><span className="nw-num">{c.at}</span></li>)}</ul>
        <Btn onClick={() => setOpen(true)} data-calls14>The last 14 days</Btn>
      <Drawer open={open} onClose={() => setOpen(false)} title="Your calls" sub={`Today: ${CALLS.taken} taken, ${CALLS.left} left`}>
        <EternaCalls c={CALLS.past} goal={15} at={new Date(Date.parse(`${READ_AT}:00-06:00`)).toISOString()} head="The last 14 days" id="nw-calls14" />
      </Drawer>
    </section>
  )
}
