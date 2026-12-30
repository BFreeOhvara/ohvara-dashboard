import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { Search, Plus, MessageSquare, MapPin, Users, UserPlus, Archive, CalendarCheck, Check, ShieldCheck, ShieldAlert, Wrench, Send, Inbox, Copy, ChevronRight } from 'lucide-react'
import { useProducts } from '../useProducts'
import { useDataSource, useSampleClients, useSampleClient, useSampleThreads, useSampleActivity, useSampleLeads } from '../data'
import { clientTimeline, leadOfClient } from '../m/appModel'
import { Avatar, Chip, Drawer, Money, Empty, Switch, useNote } from '../kit'
import { RecordDrawer, Block } from '../Record'
import { paths } from '../paths'
import { FirstRun } from '../DataState'
import { AddClients } from '../AddClients891'
import { FilterPills } from '../FilterPills'
import { CallOrCopy } from '../CallOrCopy'
import { AddPhone } from '../SubmitDeal1282'
import { targetOf } from '../../lib/deedstoneCall'
import { useAnswer, useLapse, useTeamMessage, noTeam, noTeamLine } from '../clientSaves'
import { useCheckSettings, todayFor } from '../checkSettings'
import { CLIENT_STATUS, STATUS_ORDER, clientStatusOf, clientStatus, requestTag, workingWhy, dueCheck, nextCheck, checkLists, mergeLists, mergedQuestion, shortDate, ordinal } from '../../lib/clientCheck.js'
import { stagesOf, dateWord } from '../../lib/clientStages.js'
import { StageBlock } from '../Stages911'
import '../p899.css'
import { CheckTip } from '../CheckTip'
import { SaleLine } from '../Sale1169'
import { MySaving } from '../Saving1240'
import { MyOld, OldForClient } from '../OldPolicy1250'
import { hasDraftDay, NO_DRAFT_DAY } from '../agentView'
import { Pair } from '../Pair1181' // P1181: equal side-by-side buttons

// P899 — Clients, simplified. Agents don't work clients, the team does: the agent sees whether a policy is safe
// (Working, Needs attention, Protected; Closed behind a switch) and once a month confirms it's still on the books.
// P949: one "Still on the books?" box for every draft date sits on top; each card and drawer can answer it too, and any
// client can be marked Lapsed. Rules: lib/clientCheck.js.
const fullName = c => `${c.client_first_name} ${c.client_last_name}`
const where = c => [c.carrier_name, [c.city, c.state].filter(Boolean).join(', ')].filter(Boolean).join(' · ')

// P949 — one box for every unanswered check: "These policies drafted Oct 27 – Nov 1. Are they still on the books?"
// One list of clients (each with its draft date), "Fell off?" ticks, the first 5 then Show all, and one button.
// P1029: ONE row of cards, however many columns the window fits (2 to 4; the grid never goes past 4), then Show all N.
// One column (a narrow window) keeps the first 5.
const SHOW = 5
function useCardsPerRow(ref) {
  const [cols, setCols] = useState(1)
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return undefined
    const read = () => setCols(Math.max(1, getComputedStyle(el).gridTemplateColumns.split(' ').filter(Boolean).length))
    read()
    if (typeof ResizeObserver === 'undefined') return undefined
    const ro = new ResizeObserver(read)
    ro.observe(el)
    return () => ro.disconnect()
  }, [ref])
  return cols
}
function CheckBox({ m }) {
  const { answer, busy } = useAnswer()
  const [ticked, setOff] = useState([])
  const off = ticked.filter(id => m.rows.some(r => r.c.id === id)) // P1273: one that was answered takes its tick along
  const [all, setAll] = useState(false)
  const flip = id => setOff(o => (o.includes(id) ? o.filter(x => x !== id) : [...o, id]))
  const many = m.rows.length > 1
  const rowsRef = useRef(null)
  const cols = useCardsPerRow(rowsRef)
  const per = cols > 1 ? cols : SHOW
  const shown = all ? m.rows : m.rows.slice(0, per)
  // Each draft date is answered on its own (the check is per draft); the ticks say which fell off. P1273: what didn't
  // save stays in the box with its ticks.
  const save = async () => {
    const saved = await answer(m.drafts.map(draft => ({ draft, clients: m.rows.filter(r => r.draft === draft).map(r => r.c), fellOff: off })))
    setOff(o => o.filter(id => !saved.includes(id)))
  }
  return (
    <section className="fx-tile ck-list ck-one" style={{ '--i': 0 }} aria-label="Still on the books?" data-check-box>
      <header className="ck-h">
        <span className="ck-ic"><CalendarCheck size={18} aria-hidden="true" /></span>
        <span className="tp-grow"><h2>Still on the books?</h2><p data-check-q>{mergedQuestion(m)}</p><small>{m.rows.length} {m.rows.length === 1 ? 'policy' : 'policies'} · tick only the ones that fell off</small></span>
      </header>
      <ul className="ck-rows" ref={rowsRef}>
        {shown.map(({ c, draft }) => {
          const gone = off.includes(c.id)
          return (
            <li key={c.id} className={gone ? 'is-off' : ''}>
              <Avatar name={fullName(c)} tone={gone ? 'mute' : 'warn'} />
              <span className="tp-grow"><Link to={paths.client(c.id)}><b>{fullName(c)}</b></Link><small>{[`Drafted ${shortDate(draft)}`, c.carrier_name, [c.city, c.state].filter(Boolean).join(', ')].filter(Boolean).join(' · ')}</small></span>
              <label className="ck-off"><input type="checkbox" checked={gone} disabled={busy} onChange={() => flip(c.id)} /><span>{gone ? 'Fell off' : many ? 'Fell off?' : 'No longer on the books'}</span></label>
            </li>
          )
        })}
      </ul>
      {m.rows.length > per && <button type="button" className="tp-link ck-more" data-check-more onClick={() => setAll(a => !a)}>{all ? 'Show fewer' : `Show all ${m.rows.length}`}</button>}
      <footer className="ck-f">
        {off.length === 0
          ? <button type="button" className="tp-primary fx-accent" disabled={busy} onClick={save}><Check size={16} aria-hidden="true" />{many ? 'All still on the books' : 'Still on the books'}</button>
          : <button type="button" className="tp-primary fx-accent" disabled={busy} onClick={save}><Check size={16} aria-hidden="true" />Save: {off.length} fell off{m.rows.length - off.length ? `, ${m.rows.length - off.length} still on` : ''}</button>}
        <small>{off.length ? 'Our team calls each one that fell off to save it.' : 'Tick only the ones that fell off.'}</small>
      </footer>
      <CheckTip drafts={m.drafts} to={`${paths.settings()}?tab=email`} />
    </section>
  )
}

// P911: when the client came on: "Sold Oct 27", or "Added by you Nov 3".
const cameOn = c => (c.added ? `Added by you ${dateWord(c.submitted) || ''}` : `Sold ${dateWord(c.submitted) || ''}`).trim()
// P911: the card's one line for where a client stands.
function standOf(c, st, due) {
  if (st === 'working') {
    const s = stagesOf(c)
    return { kicker: s.current ? `Stage ${s.at} of ${s.of}` : s.label, text: s.current ? s.current.label : workingWhy(c), stages: s }
  }
  if (st === 'needs_attention' && due) return { kicker: 'Monthly check', text: `Still on the books? It drafted ${shortDate(due.draft)}.` }
  if (st === 'closed') return { kicker: 'Closed', text: c.track?.closed || c.note || 'Gone for good.' }
  return { kicker: 'Protected', text: 'Nothing needed' }
}

// P911: every card the same shape: name, carrier · city, state, "Drafts the 12th · Sold Oct 27", one line for where it
// stands, and the buttons pinned at the bottom. No premium (it's optional; the drawer shows it if entered).
function ClientCard({ c, i, today, settings, onLapsed }) {
  const { answer, busy } = useAnswer()
  const st = clientStatusOf(c, today, settings)
  const { tone, label } = clientStatus(st)
  const name = fullName(c)
  const due = st === 'needs_attention' ? dueCheck(c, today, settings) : null
  const stand = standOf(c, st, due)
  const canLapse = st !== 'closed' && !c.fixing && !c.fromLead && !(c.missed && !c.missed.done)
  return (
    <article className={`fx-card fx-ccard ck-card is-${tone}`} style={{ '--i': i }}>
      <Link to={paths.client(c.id)} className="fx-cover" aria-label={`Open ${name}`} />
      <div className="fx-ccard-top"><Avatar name={name} tone={tone} /><span className="fx-tag">{label}</span></div>
      <h3>{name}</h3>
      <p className="ck-where">{where(c) || 'Details to be added'}</p>
      <p className="ck-dates">{hasDraftDay(c) ? <span>Drafts the <b>{ordinal(Number(c.draft_day))}</b></span> : <span data-no-draft>{NO_DRAFT_DAY}</span>}<span>{cameOn(c)}</span></p>
      <div className={`ck-stand is-${st}`}>
        <small>{stand.kicker}</small>
        <span>{stand.text}</span>
        {stand.stages && <span className="sl-bar" aria-hidden="true">{stand.stages.steps.map(s => <i key={s.key} className={`is-${s.state}`} />)}</span>}
      </div>
      <div className="fx-ccard-bot ck-bot">
        {due && <Pair sm>
          <button type="button" className="tp-primary sm fx-accent fx-over" disabled={busy} onClick={() => answer([{ draft: due.draft, clients: [c] }])}>Yes</button>
          <button type="button" className="tp-btn ov-ghost sm fx-over" disabled={busy} onClick={() => answer([{ draft: due.draft, clients: [c], fellOff: [c.id] }])}>No</button>
        </Pair>}
        {!due && canLapse && onLapsed && <button type="button" className="tp-btn ov-ghost sm fx-over ck-lapse" onClick={() => onLapsed(c)}>Lapsed</button>}
        <span className="tp-grow" />
        <Link to={paths.messages()} className="fx-mini fx-over" aria-label={`Message the team about ${name}`}><MessageSquare size={14} /></Link>
      </div>
    </article>
  )
}

function ClientDrawer({ id, onClose, today, settings, onLapsed }) {
  const { data: c } = useSampleClient(id)
  const { data: threads } = useSampleThreads()
  const { data: act } = useSampleActivity()
  const { data: leads } = useSampleLeads()
  const navigate = useNavigate()
  const { answer, busy } = useAnswer()
  const note = useNote()
  const [appLink, setAppLink] = useState(false)
  const name = fullName(c)
  const st = clientStatusOf(c, today, settings)
  const { tone, label, sub } = clientStatus(st)
  const tag = requestTag(c)
  const due = st === 'needs_attention' ? dueCheck(c, today, settings) : null
  const next = st === 'protected' ? nextCheck(c, today, settings) : null
  const thread = threads.find(t => t.client_id === c.id)
  const box = useTeamMessage(c, thread)
  // P911: premium is optional; it shows only when it was entered.
  // P1126: only what we actually know; a field nobody entered isn't shown at all.
  const facts = [['Name', name], ['Phone', c.client_phone], ['City', c.city], ['State', c.state], ['Carrier', c.carrier_name],
    ['Draft date', c.draft_day ? `The ${ordinal(Number(c.draft_day))} of each month` : 'Missing'], [c.added ? 'Added by you' : 'Sold', dateWord(c.submitted)],
    ...(Number(c.monthly_premium) > 0 ? [['Monthly premium', <Money key="p" v={c.monthly_premium} />]] : []), ['Notes', c.notes]].filter(([, v]) => v)
  const onTrack = st === 'working' || (st === 'closed' && c.track?.closed)
  // P1002: what the phone already had. A timeline of what happened, the lead this client came from, and their app link.
  const timeline = clientTimeline(c, act, stagesOf(c))
  const from = leadOfClient(c, leads)
  const link = `${window.location.origin}/template/d/client?c=${c.id}`
  const copyLink = async () => { setAppLink(false); try { await navigator.clipboard.writeText(link); note('Link copied') } catch { note.bad('Couldn’t copy the link') } }
  return (
    <RecordDrawer label={name} kicker={`Client · since ${c.submitted}`} tone={tone} onClose={onClose}
      hero={<>
        <div className="fx-hero-top"><span className="fx-when">{st === 'protected' ? <ShieldCheck size={13} aria-hidden="true" /> : <ShieldAlert size={13} aria-hidden="true" />}{sub}</span><Chip tone={tone}>{label}</Chip></div>
        <h2>{name}</h2>
        <p><MapPin size={13} aria-hidden="true" />{where(c) || 'No details yet'}</p>
        {tag && <p className="ck-req-hero"><Wrench size={13} aria-hidden="true" />{tag}</p>}
      </>}
      actions={<>
        <CallOrCopy phone={c.client_phone} target={targetOf('client', c)} closed={st === 'closed'} />{!c.client_phone && <AddPhone client={c.id} />} {/* P1190: Call on a desktop too */}
        <span className="tp-grow" />
        {st !== 'closed' && <button type="button" className="tp-btn ov-ghost" onClick={() => setAppLink(true)}><Send size={14} aria-hidden="true" />Send app link</button>}
        {st !== 'closed' && !c.fixing && !due && onLapsed && <button type="button" className="tp-btn ov-ghost" onClick={() => onLapsed(c)}>Lapsed</button>}
      </>}>
      <OldForClient id={c.id} />
      {/* P1169: the sale's AP: on the lead it came from, else on the client (submitted without a lead). Not for a
          book the agent added. */}
      {from?.stage === 'sold' ? <SaleLine lead={from} /> : !c.added && <SaleLine client={{ id: c.id, name, sale: c.sale || null }} />}
      {due && (
        <section className="fx-blk fx-attn ck-ask">
          <header><h3><CalendarCheck size={16} aria-hidden="true" />Still on the books?</h3></header>
          <p className="tp-mid">{c.client_first_name}{'’'}s policy drafted on {shortDate(due.draft)}. Is it still on the books?</p>
          <div className="tp-row tp-wrap">
            <button type="button" className="tp-primary sm fx-accent" disabled={busy} onClick={() => answer([{ draft: due.draft, clients: [c] }])}>Yes, still on the books</button>
            <button type="button" className="tp-btn ov-ghost" disabled={busy} onClick={() => answer([{ draft: due.draft, clients: [c], fellOff: [c.id] }])}>No</button>
            {onLapsed && <button type="button" className="tp-btn ov-ghost" onClick={() => onLapsed(c)}>Lapsed</button>}
          </div>
        </section>
      )}
      {/* P911: every Working client shows the steps we take, so nothing is forgotten (read-only; the team moves them). */}
      {onTrack && <StageBlock c={c} />}
      {st === 'closed' && !c.track?.closed && <Block title="Closed"><p className="tp-mid">{c.note || 'Gone for good. Nothing more from the team.'}</p></Block>}
      <Block title="Details" aside={next ? <span className="ck-next">Next check {shortDate(next.askOn)}</span> : null}>
        <dl className="fx-facts">{facts.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
      </Block>
      <Block title="Timeline" sub={`What has happened on ${c.client_first_name}’s policy`}>
        {timeline.length
          ? <ol className="tp-tl fx-tl ck-tl">{timeline.map(e => <li key={e.id} className="done"><i /><div><b>{e.text}</b>{e.at && <small>{e.at}</small>}</div></li>)}</ol>
          : <p className="tp-sub">Nothing yet.</p>}
      </Block>
      <Block title={`Where ${c.client_first_name} came from`}>
        {from
          ? <button type="button" className="tp-btn ov-ghost fx-self" onClick={() => navigate(paths.lead(from.id))}><Inbox size={14} aria-hidden="true" />{from.first_name} {from.last_name}, your lead{from.created || from.came ? ` · came in ${from.created || from.came}` : ''}<ChevronRight size={14} aria-hidden="true" /></button>
          : <p className="tp-mid">{c.added ? 'You added this client. From your own book.' : 'Not from an Ohvara lead. Submitted by you.'}</p>}
      </Block>
      <Block title="Messages" sub="You and the team on this client">
        {thread?.messages?.length
          ? <ol className="tp-tl fx-tl ck-tl">{thread.messages.map(m => <li key={m.id} className="done"><i /><div><b>{m.from === 'me' ? 'You' : 'Our team'}</b><span>{m.text}</span><small>{m.at}</small></div></li>)}</ol>
          : <p className="tp-sub">No messages yet.</p>}
        {noTeam(c) ? <p className="tp-sub" data-no-team>{noTeamLine(c)}</p> : <>
          <textarea className="tp-input fx-ta" aria-label="Message the team" placeholder="Write a message" value={box.text} onChange={e => box.setText(e.target.value)} />
          {box.text.trim() && <button type="button" className="tp-primary sm fx-accent fx-self" disabled={box.busy} onClick={box.submit}>{box.busy ? 'Sending' : 'Send'}</button>}
        </>}
      </Block>
      <Drawer open={appLink} onClose={() => setAppLink(false)} title="Send app link" sub={`${c.client_first_name}’s own page: their policy, and changes that go straight to our team`}
        footer={<button type="button" className="tp-primary fx-accent" onClick={copyLink}><Copy size={14} aria-hidden="true" />Copy link</button>}>
        <p className="tp-mid">Texting it to {c.client_first_name} starts when texting is live. Until then, copy the link and send it yourself.</p>
        <p className="tp-sub" style={{ wordBreak: 'break-all' }}>{link}</p>
      </Drawer>
    </RecordDrawer>
  )
}

export default function Clients() {
  const { id } = useParams()
  // P1107: Add clients, Lapsed and the first-run Submit only with a plan that includes servicing.
  const { serve } = useProducts()
  const navigate = useNavigate()
  const { data: clients } = useSampleClients()
  const { lapse, busy: lapseBusy } = useLapse()
  const source = useDataSource()
  const settings = useCheckSettings()
  const today = todayFor(source)
  const [params, setParams] = useSearchParams()
  const [q, setQ] = useState('')
  const [adding, setAdding] = useState(params.get('add') === '1')
  const [lapsing, setLapsing] = useState(null)
  const showClosed = params.get('closed') === '1'
  const stage = params.get('stage') || 'all'
  const statusOf = useMemo(() => new Map(clients.map(c => [c.id, clientStatusOf(c, today, settings)])), [clients, today, settings])
  const counts = useMemo(() => Object.fromEntries(Object.keys(CLIENT_STATUS).map(s => [s, clients.filter(c => statusOf.get(c.id) === s).length])), [clients, statusOf])
  const lists = useMemo(() => checkLists(clients, today, settings), [clients, today, settings])
  const merged = useMemo(() => mergeLists(lists), [lists])
  const open = clients.filter(c => showClosed || statusOf.get(c.id) !== 'closed')
  const rows = open.filter(c => (stage === 'all' || statusOf.get(c.id) === stage) && `${fullName(c)} ${c.client_phone} ${c.carrier_name || ''}`.toLowerCase().includes(q.trim().toLowerCase()))
  const keys = showClosed ? [...STATUS_ORDER, 'closed'] : STATUS_ORDER
  const options = [{ key: 'all', label: 'All', count: open.length }, ...keys.map(k => ({ key: k, label: CLIENT_STATUS[k].label, count: counts[k], tone: CLIENT_STATUS[k].tone, title: CLIENT_STATUS[k].sub }))]
  const keep = extra => ({ ...(showClosed ? { closed: '1' } : {}), ...extra })
  const setStage = k => setParams(keep(k === 'all' ? {} : { stage: k }), { replace: true })
  const setClosed = on => setParams(on ? { closed: '1', stage: 'closed' } : {}, { replace: true })
  // P1273: the question closes once it's marked; when it didn't save it stays up, with why in the note.
  const lapseIt = async () => { if (await lapse(lapsing, today)) setLapsing(null) }
  const showLists = lists.length > 0 && (stage === 'all' || stage === 'needs_attention') && !q.trim()
  return (
    <div className="tp-page fx-page">
      <div className="fx-tools">
        <label className="fx-find"><Search size={16} aria-hidden="true" /><input aria-label="Find a client" placeholder="Find a client, phone or carrier" value={q} onChange={e => setQ(e.target.value)} /></label>
        <FilterPills label="Status" value={stage} onChange={setStage} items={options} />
        <label className="lc-closedsw"><Archive size={15} aria-hidden="true" /><span>Show closed</span><Switch on={showClosed} label="Show closed clients" onChange={setClosed} /></label>
        <span className="tp-grow" />
        {serve && <button type="button" className="tp-btn ov-ghost" onClick={() => setAdding(true)}><UserPlus size={16} />Add clients</button>}
        <Link to={paths.submit()} className="tp-primary fx-accent"><Plus size={16} />Submit a policy</Link>
      </div>

      {!q.trim() && stage === 'all' && <><MySaving /><MyOld /></>}
      {showLists && <div className="ck-lists is-one" aria-label="Monthly check"><CheckBox m={merged} /></div>}

      <div className="fx-cgrid ck-grid" aria-label="Clients">
        {rows.map((c, i) => <ClientCard key={c.id} c={c} i={i} today={today} settings={settings} onLapsed={serve ? setLapsing : null} />)}
        {rows.length === 0 && clients.length > 0 && <section className="fx-tile"><Empty title={stage === 'needs_attention' ? 'Nothing to check' : 'No clients match'} sub={stage === 'needs_attention' ? 'Every policy is confirmed on the books. The next check comes 3 days after each draft.' : 'Check the spelling, or show every status.'} /></section>}
        {clients.length === 0 && serve && <FirstRun icon={Users} title="Your clients show here" sub="Submit a sale and our team takes it from there. You just see whether each policy is safe, and once a month confirm it’s still on the books."><Link to={paths.submit()} className="tp-primary fx-accent"><Plus size={16} />Submit your first policy</Link><button type="button" className="tp-btn ov-ghost" onClick={() => setAdding(true)}><UserPlus size={16} />Add clients you already have</button></FirstRun>}
      </div>

      <AddClients open={adding} onClose={() => setAdding(false)} />
      <Drawer open={!!lapsing} center onClose={() => setLapsing(null)} title="Mark lapsed?" sub={lapsing ? fullName(lapsing) : ''}
        footer={<button type="button" className="tp-primary fx-accent" disabled={lapseBusy} onClick={lapseIt}>Yes, it lapsed</button>}>
        <p className="tp-mid">It moves to Working and our team calls {lapsing?.client_first_name} to get it back on. Nothing else for you to do.</p>
      </Drawer>
      {id && (source === 'sample' || clients.some(c => c.id === id)) && <ClientDrawer id={id} today={today} settings={settings} onLapsed={serve ? setLapsing : null} onClose={() => navigate(paths.clients(stage === 'all' ? undefined : stage))} />}
    </div>
  )
}
