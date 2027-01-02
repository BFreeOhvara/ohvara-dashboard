import { useEffect, useRef, useState } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { ChevronDown, ExternalLink, LifeBuoy, Phone } from 'lucide-react'
import { Chip, Drawer, Empty, useNote } from './kit'
import { Select } from './Select'
import { paths } from './paths'
import { DeedstoneCallButton } from './DeedstoneCall'
import { telOf } from './phoneMask'
import { targetOf } from '../lib/deedstoneCall'
import { US_STATES } from '../lib/usStates.js'
import { shortDate } from '../lib/tracker1223.js'
import { apOf, clientWord, dollars, lastWord, lostOf, many, policies, savedWord, splitMine, splitTeam, whereWord, wordsFor } from '../lib/saving1240.js'
import { useMySaving, useTeamSaving } from './useSaving1240'
import { useAct } from './savingAct1240'
import './saving1240.css'

// P1240 (Quincy's idea) — policies that need saving. The agent's own list sits on top of Clients; their leaders get one line on the
// Agents page that opens the team's. A client here is a first name and one letter, the way Eterna sent it.
const ETERNA = 'https://portal.goeterna.com/policies'
const FIRST = 5
const facts = x => [x.carrier, x.st, x.ap ? `${dollars(x.ap)} AP` : null].filter(Boolean).join(' · ')
const wants = loc => new URLSearchParams(loc.search).get('saving') === '1'

const Fold = ({ label, open, onToggle, children, ...rest }) => <div className="s40-fold" {...rest}><button type="button" className="t23-fold" aria-expanded={open} onClick={onToggle}>{label}<ChevronDown size={14} aria-hidden="true" /></button>{open && children}</div>
export function Line({ x, children, sub, todo }) {
  const w = wordsFor(x)
  return <div className={`s40-line is-${w.tone}`}><i aria-hidden="true" /><p><b>{clientWord(x)}</b> <span className="s40-facts">{facts(x)}</span><span className="s40-what"><strong>{w.what}.</strong> {todo || w.todo}</span>{sub && <small>{sub}</small>}</p>{children}</div>
}

// ── The agent's own ──────────────────────────────────────────────────────────────────────────────────────────────────
export function MySaving() {
  const { data: d, put, reload, api } = useMySaving()
  const [busy, go] = useAct(put, reload)
  const [all, setAll] = useState(false), [fold, setFold] = useState(null), [more, setMore] = useState(null)
  const box = useRef(null), loc = useLocation(), has = !!d
  useEffect(() => { if (has && wants(loc)) box.current?.scrollIntoView({ block: 'start' }) }, [has, loc])
  if (!d) return null // off for this team, still loading, or it didn't load: Clients is as it was
  const { now, waiting, ours } = splitMine(d), saved = savedWord(d.saved), offers = d.offers || [], away = d.away || []
  if (!now.length && !waiting.length && !ours.length && !offers.length && !away.length && !saved) return null
  const act = (x, a, said) => go(() => api.act(x.id, a), said)
  const toggle = k => setFold(f => (f === k ? null : k))
  const shown = all ? now : now.slice(0, FIRST)
  return (
    <section ref={box} className="fx-tile s40" aria-labelledby="s40-h" data-saving="mine">
      <header className="s40-h"><h2 id="s40-h"><LifeBuoy size={18} aria-hidden="true" />Needs saving</h2>
        <span>{now.length ? <><b><span className="tm-mono">{now.length}</span> {now.length === 1 ? 'policy' : 'policies'}</b> · <b className="tp-money">{dollars(apOf(now))}</b> AP</> : 'Nothing for you right now'}</span>{saved && <Chip tone="green">{saved}</Chip>}</header>
      {offers.map(o => (
        <div key={o.id} className="t44-card s40-offer" data-saving-offer={o.id}>
          <p><b>Your leader is offering you {clientWord(o)}</b><small>{facts(o)}. {wordsFor(o).what}. {o.from} has it now. You get the number if you take it.</small></p>
          <div className="s40-acts"><button type="button" className="tp-primary fx-accent" disabled={busy} onClick={() => go(() => api.answer(o.id, true), `${clientWord(o)} is yours. ${o.from} can see that`)}>Take it</button>
            <button type="button" className="tp-btn ov-ghost" disabled={busy} onClick={() => go(() => api.answer(o.id, false), 'Passed. Your leader picks someone else')}>Pass</button></div>
        </div>
      ))}
      {shown.length > 0 && <ul className="s40-list">{shown.map(x => (
        <li key={x.id} data-saving-item={x.id}>
          <Line x={x} sub={[x.from && `From ${x.from}`, x.fixed ? `You said it’s fixed ${shortDate(x.fixed)}. Eterna still says ${x.word || 'the same'}` : lastWord(x.last), x.gone && `Eterna stopped showing it ${shortDate(x.gone)}`].filter(Boolean).join(' · ')} />
          {x.maybe && <div className="s40-maybe"><span>Is this your client <b>{x.maybe.name}</b>?</span>
            <button type="button" className="fx-pillbtn" disabled={busy} onClick={() => act(x, 'client_yes', 'Got it. You can call from here now')}>Yes</button><button type="button" className="fx-pillbtn" disabled={busy} onClick={() => act(x, 'client_no', 'Got it. We won’t ask again')}>No</button></div>}
          <div className="s40-acts">
            {x.stopped ? <span className="s40-stop">They asked not to be called</span>
              : x.phone && x.client ? <DeedstoneCallButton target={targetOf('client', { id: x.client, client_first_name: x.first, client_last_name: x.last1, client_phone: x.phone })} className="tp-primary fx-accent" onCall={() => act(x, 'called')}><Phone size={16} aria-hidden="true" />Call</DeedstoneCallButton>
                : x.phone ? <a className="tp-primary fx-accent" href={telOf(x.phone)} onClick={() => act(x, 'called')}><Phone size={16} aria-hidden="true" />Call</a>
                  : <a className="tp-primary fx-accent" href={ETERNA} target="_blank" rel="noreferrer" title="Their number isn’t in Ohvara">Number’s in Eterna<ExternalLink size={14} aria-hidden="true" /></a>}
            {lostOf(x) ? <button type="button" className="tp-btn ov-ghost" disabled={busy} onClick={() => act(x, 'gone', `${clientWord(x)} is off your list`)}>Take it off my list</button> : <>
            <button type="button" className="tp-btn ov-ghost" disabled={busy} onClick={() => act(x, 'fixed', 'Nice. It counts once Eterna shows it')}>Fixed</button>
            <button type="button" className="tp-btn ov-ghost" disabled={busy} onClick={() => act(x, 'working', 'Got it. Your days start again')}>Working on it</button>
            <button type="button" className="tp-btn ov-ghost" disabled={busy} onClick={() => act(x, 'no_reach', 'Got it. Try again tomorrow')}>Can’t reach</button></>}
            <button type="button" className="s40-more" aria-expanded={more === x.id} onClick={() => setMore(m => (m === x.id ? null : x.id))}>More</button>
          </div>
          {more === x.id && <div className="s40-acts is-more">
            {!lostOf(x) && <button type="button" className="fx-pillbtn" disabled={busy} onClick={() => act(x, 'gone', `${clientWord(x)} is off your list`)}>Gone for good</button>}
            <button type="button" className="fx-pillbtn" disabled={busy} onClick={() => act(x, 'stop', 'Off your list. Nobody here will be offered them')}>Asked not to be called</button>
            {x.client && <button type="button" className="fx-pillbtn" disabled={busy} onClick={() => act(x, 'client_off', 'Taken off. The policy stays on your list')}>Not this client</button>}</div>}
        </li>
      ))}</ul>}
      {now.length > shown.length && <button type="button" className="t30-all" onClick={() => setAll(true)}>Show all {now.length}</button>}
      {waiting.length > 0 && <Fold label={`Waiting for Eterna to show it (${waiting.length})`} open={fold === 'wait'} onToggle={() => toggle('wait')} data-saving-fold="wait"><ul className="s40-list is-quiet">{waiting.map(x => <li key={x.id}><Line x={x} sub={`You said it’s fixed ${shortDate(x.fixed)}`} /></li>)}</ul></Fold>}
      {ours.length > 0 && <Fold label={`Our team is calling (${ours.length})`} open={fold === 'ours'} onToggle={() => toggle('ours')} data-saving-fold="ours"><ul className="s40-list is-quiet">{ours.map(x => <li key={x.id}><Line x={{ ...x, times: 1 }} sub={x.by ? `We call by ${shortDate(x.by)}. Nothing for you to do` : 'Nothing for you to do'} /></li>)}</ul></Fold>}
      {away.length > 0 && <Fold label={`With someone else (${away.length})`} open={fold === 'away'} onToggle={() => toggle('away')} data-saving-fold="away"><ul className="s40-list is-quiet">{away.map(x => <li key={x.id}><Line x={x} sub={`${x.with} has it${x.day ? ` since ${shortDate(x.day)}` : ', from Eterna'}`} /></li>)}</ul></Fold>}
    </section>
  )
}

// On Clients for an agent without Servicing: the list by itself, over the Coming soon.
export const SavingAlone = () => <div className="s40-alone"><MySaving /></div>
// One line on Home while something is theirs to do, so it's found without the bell.
export function SavingLine({ phone = false }) {
  const { data: d } = useMySaving()
  if (!d) return null
  const { now } = splitMine(d), offers = d.offers?.length || 0
  if (!now.length && !offers) return null
  return <Link to={`${paths.clients()}?saving=1`} state={phone ? { tab: 'home' } : undefined} className={`fx-tile s40-bar${now.some(x => wordsFor(x).tone === 'rose') ? ' is-pick' : ''}`} data-saving="line"><LifeBuoy size={18} aria-hidden="true" />
    <span className="tp-grow"><b>{now.length ? `${policies(now.length)} ${now.length === 1 ? 'needs' : 'need'} saving` : 'Your leader is offering you a client'}</b><small>{[now.length > 0 && `${dollars(apOf(now))} AP`, now.length > 0 && offers > 0 && 'and an offer from your leader', !now.length && 'Take it or pass'].filter(Boolean).join(' · ')}</small></span><span className="s40-go">Open</span></Link>
}

// ── Their leaders ────────────────────────────────────────────────────────────────────────────────────────────────────
export function TeamSaving({ Line = null }) { // Line (P1302) = the new look's own row in place of the bar; the sheet stays this one
  const s = useTeamSaving(), loc = useLocation(), d = s.data
  const [open, setOpen] = useState(() => wants(loc)), [came, setCame] = useState(loc.key)
  if (came !== loc.key) { setCame(loc.key); if (wants(loc)) setOpen(true) }
  if (!d || (!d.n && !d.saved?.n)) return null
  const { pick, waited } = splitTeam(d.items)
  return <>
    {Line ? <Line n={d.n} title={d.n ? `${policies(d.n)} ${d.n === 1 ? 'needs' : 'need'} saving` : 'No policies need saving'} line={d.n ? `${dollars(d.ap)} AP at risk` : savedWord(d.saved)} open={() => setOpen(true)} /> : <button type="button" className={`fx-tile s40-bar${pick.length ? ' is-pick' : ''}`} onClick={() => setOpen(true)} data-saving="team" data-n={d.n}>
      <LifeBuoy size={18} aria-hidden="true" />
      <span className="tp-grow"><b>{d.n ? `${policies(d.n)} ${d.n === 1 ? 'needs' : 'need'} saving` : 'No policies need saving'}</b>
        <small>{[d.n > 0 && `${dollars(d.ap)} AP at risk`, pick.length > 0 && `${pick.length} for you to pick`, waited.length > 0 && `${waited.length} waited ${many(d.days.leader, 'day')}`, savedWord(d.saved)].filter(Boolean).join(' · ')}</small></span>
      <span className="s40-go">Open</span>
    </button>}
    <TeamDrawer s={s} open={open} onClose={() => setOpen(false)} />
  </>
}
function TeamDrawer({ s, open, onClose }) {
  const { data: d, put, reload, api } = s, [busy, go] = useAct(put, reload)
  const [on, setOn] = useState(null), [fold, setFold] = useState(null)
  const g = splitTeam(d.items)
  const row = x => <TeamRow key={x.id} x={x} open={on === x.id} onOpen={() => setOn(o => (o === x.id ? null : x.id))} busy={busy} go={go} api={api} />
  return (
    <Drawer open={open} onClose={onClose} title="Policies that need saving" sub={d.n ? `${policies(d.n)}, ${dollars(d.ap)} AP at risk` : 'Nothing at risk'}>
      <div className="t23-p s40-team" data-saving-team>
        {savedWord(d.saved) && <p><Chip tone="green">{savedWord(d.saved)}</Chip></p>}
        {!d.n && <Empty title="All clear" sub="Pending, missed and lapsed policies show here when Eterna has them." />}
        {g.pick.length > 0 && <section className="t23-sec" data-saving-group="pick"><h3>Pick who tries next ({g.pick.length})</h3><ul className="s40-list">{g.pick.map(row)}</ul></section>}
        {g.waited.length > 0 && <section className="t23-sec" data-saving-group="waited"><h3>Waited {many(d.days.leader, 'day')} ({g.waited.length})</h3><ul className="s40-list">{g.waited.map(row)}</ul></section>}
        {g.rest.length > 0 && <section className="t23-sec" data-saving-group="rest"><Fold label={`Being worked (${g.rest.length})`} open={fold === 'rest' || !(g.pick.length + g.waited.length)} onToggle={() => setFold(f => (f === 'rest' ? null : 'rest'))}><ul className="s40-list">{g.rest.map(row)}</ul></Fold></section>}
        {g.lost.length > 0 && <section className="t23-sec" data-saving-group="lost"><Fold label={`Lost, nothing to save (${g.lost.length})`} open={fold === 'lost' || !(g.pick.length + g.waited.length + g.rest.length)} onToggle={() => setFold(f => (f === 'lost' ? null : 'lost'))}><ul className="s40-list">{g.lost.map(row)}</ul></Fold></section>}
        <section className="t23-sec"><Fold label="Days" open={fold === 'days'} onToggle={() => setFold(f => (f === 'days' ? null : 'days'))} data-saving-fold="days"><Days key={JSON.stringify(d.days)} d={d.days} busy={busy} onSave={(a, b, c) => go(() => api.days(a, b, c), 'Saved')} /></Fold></section>
      </div>
    </Drawer>
  )
}
export function TeamRow({ x, open, onOpen, busy, go, api, extra }) {
  const note = useNote(), [who, setWho] = useState(null), [finding, setFinding] = useState(false)
  const find = async st => { setFinding(true); try { setWho(await api.takers(x.id, st)) } catch (e) { note.bad(e.message) } finally { setFinding(false) } }
  const choose = async (what, said, to) => { if (await go(() => api.choose(x.id, what, to), said)) setWho(null) }
  const name = x.holder || x.agent, lost = lostOf(x)
  return (
    <li data-saving-item={x.id} data-level={x.level}>
      <button type="button" className="s40-open" aria-expanded={open} onClick={onOpen}><Line x={x} sub={[whereWord(x), extra].filter(Boolean).join(' · ')} /></button>
      {open && <div className="s40-pick">
        {x.vas ? <p className="t23-src">Our team is already calling them, so nobody else should.</p>
          : x.stopped ? <p className="t23-src">They asked not to be called, so nobody can be offered them.</p>
            : who ? <div className="s40-who" data-saving-who>
              {!who.st ? <><p className="t23-src">Which state is {clientWord(x)} in? Only someone licensed there can take it.</p><Select label="State" value="" onChange={find} options={US_STATES.map(s => ({ value: s.code, label: s.name }))} placeholder="Pick a state" /></>
                : who.people.length ? <><p className="t23-src">Licensed in {who.st}. They can take it or pass.</p><div className="s40-acts">{who.people.map(p => <button key={p.id} type="button" className="tp-btn ov-ghost" disabled={busy} onClick={() => choose('offer', `Offered to ${p.name}`, p.id)}>{p.name}</button>)}</div></>
                  : <p className="t23-src">Nobody else on your team is licensed in {who.st}{x.last?.act === 'passed' ? ', or they passed' : ''}.</p>}
              <button type="button" className="s40-more" onClick={() => setWho(null)}>Back</button></div>
              : <div className="s40-acts">
                {x.seen && !lost && <button type="button" className="tp-primary fx-accent" disabled={busy} onClick={() => choose('keep', `${name} keeps trying. They’ll hear about it`)}>{String(name).split(' ')[0]} keeps trying</button>}
                {!lost && <button type="button" className={x.seen ? 'tp-btn ov-ghost' : 'tp-primary fx-accent'} disabled={busy || finding || !!x.offer} onClick={() => find(null)}>Offer to a teammate</button>}
                {x.can_vas && !lost && <button type="button" className="tp-btn ov-ghost" disabled={busy} onClick={() => choose('vas', 'Our team will call them')}>Give to our team</button>}
                {(x.holder || x.offer) && <button type="button" className="tp-btn ov-ghost" disabled={busy} onClick={() => choose('back', `Back with ${x.agent}`)}>{x.offer ? 'Take the offer back' : `Give back to ${String(x.agent).split(' ')[0]}`}</button>}
                <button type="button" className={lost ? 'tp-primary fx-accent' : 'tp-btn ov-ghost'} disabled={busy} onClick={() => choose('gone', `${clientWord(x)} is off the list`)}>{lost ? 'Take it off the list' : 'Gone for good'}</button></div>}
      </div>}
    </li>
  )
}
const nums = (a, b) => Array.from({ length: b - a + 1 }, (_, i) => ({ value: String(a + i), label: a + i === 0 ? 'Right away' : many(a + i, 'day') }))
function Days({ d, busy, onSave }) {
  const [v, setV] = useState({ pending: String(d.pending), leader: String(d.leader), decide: String(d.decide) })
  const bad = Number(v.decide) <= Number(v.leader), same = ['pending', 'leader', 'decide'].every(k => v[k] === String(d[k]))
  const pick = (k, label, from, to) => <div className="t23-rule"><span className="tp-grow"><b>{label}</b></span><Select label={label} value={v[k]} search={false} onChange={x => setV(o => ({ ...o, [k]: x }))} options={nums(from, to)} /></div>
  return <div className="s40-days">
    {pick('pending', 'A pending policy joins the list', 0, 30)}{pick('leader', 'You hear about it after', 1, 14)}{pick('decide', 'You pick who tries next after', 2, 30)}
    {bad && <p className="t23-src" role="alert">You pick after you hear, so that has to be more days.</p>}
    <button type="button" className="tp-primary fx-accent" disabled={busy || bad || same} onClick={() => onSave(Number(v.pending), Number(v.leader), Number(v.decide))}>Save</button></div>
}
// On one person's page: theirs, in a line each.
export function PersonSaving({ person }) {
  const list = (useTeamSaving(!!person).data?.items || []).filter(x => x.person === person)
  if (!list.length) return null
  return <section className="t23-sec" aria-labelledby="s40-p" data-saving-person={person}><h3 id="s40-p">Policies that need saving</h3>
    <p className="t23-src">{policies(list.length)}, {dollars(apOf(list))} AP at risk.</p><ul className="s40-list is-quiet">{list.slice(0, FIRST).map(x => <li key={x.id}><Line x={x} sub={whereWord(x)} /></li>)}</ul>
    {list.length > FIRST && <p className="t23-src">And {list.length - FIRST} more on the Agents page.</p>}</section>
}
