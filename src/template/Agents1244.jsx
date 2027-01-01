import { useEffect, useRef, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { BookOpen, ChevronRight, CircleDollarSign, CloudDownload, FileCheck2, GraduationCap, ListChecks, MessageCircleQuestion, Search, SlidersHorizontal, UserPlus } from 'lucide-react'
import { PageError } from '../components/shared/PageError'
import { LogoWait } from '../components/shared/Loader'
import { useNote, Avatar, Chip, Drawer, Empty } from './kit'
import { Select } from './Select'
import { useExit } from './motion'
import { BottomSheet } from './m/AppKit'
import { ap, leaderWord, liveOf } from '../lib/team1120'
import { STATUS, stepWord, daysSince, shortDate, waitingCarriers, withRules } from '../lib/tracker1223.js'
import { licensingOf, viewOf } from '../lib/team1230'
import { countPeople, filterPeople, findOne, neediest, splitPeople, viewSteps } from '../lib/team1244.js'
import { findQuiet, hasSubs, quietLists, quietOne, readEterna, sameInEterna, subOf, subWord, whenOf } from '../lib/eterna1289.js'
import { dayOfCourse } from '../lib/path1234.js'
import { saidWord } from '../lib/licensed1278.js'
import { ChapterCell, GroupStuck, XcelSheet } from './Chapters1234'
import { useAthena } from './useAthena1224'
import { useTrackerAsks } from './useTrackerAsks1233'
import { useTurns } from './useTurns1300'
import { TurnsNeed } from './Turns1300'
import { SendPages } from './SendPages1300'
import { NeedRules } from './NeedRules1300'
import { emptyWord } from '../lib/need1300.js'
import { LeaderCallAsks, LeaderLinkSheet } from './LeaderLink1225'
import TeamJoinLink from './TeamJoinLink1184'
import { WaOnly } from './WaOnly1282'
import TrackerImport from './TrackerImport1223'
import AddPerson from './AddPerson1223'
import { Rules, Training } from './Tracker1223'
import Person from './Person1244'
import EternaPerson from './EternaPerson1289'
import { CameLine, QuietLists, QuietRow, SubCell, SubmittedCard } from './EternaPeople1289'
import { Part } from './Part1234'
import { EternaAsk, EternaDrawer } from './Eterna1237'
import { UplineAsk } from './Packet1301'
import { readyOf, readyWord } from '../lib/ready1301.js'
import { HandbookAsk, HandbookDrawer } from './Handbook1229'
import { PayAdminDrawer } from './PayAdmin1243'
import { SAMPLE_PAY_ADMIN } from './paySample1243.js'
import { PAY_ADMIN } from '../hooks/payReal1243'
import { isStale, whenWord } from '../lib/door1237.js'
import { TeamSaving } from './Saving1240'
import { FormsDrawer, FormsNeed } from './Forms1239'
import { needsLeader } from '../lib/forms1239.js'
import { useRun } from './addMenu1244'
import './team1210.css'
import './team1230.css'
import './tracker1223.css'
import './tracker1230.css'
import './agents1244.css'

// P1244 (Brayden, Dec 23) — "It should just be an agents page, and you would see unlicensed and licensed, and they would
// automatically be tracked." One list of everyone on the team in two views, Getting licensed and Licensed; each person is
// in one of them, once, and moves across by themselves. A row opens the one page about that person (Person1244.jsx).
// It replaces the Agents list (P1230) and the Tracker tab (P1223); Admin › Agents › Our team is the same page (P1285).
const VIEWS = [['new', 'Getting licensed'], ['lic', 'Licensed']]
const COUNTS = ['off', 'watch', 'on']
const HEADS = { new: ['Course', 'Exam', 'Cutoff'], lic: ['Now', 'Carriers', 'Close rate', 'Sales', 'AP'], all: ['Now', 'Appointments', 'Sales', 'AP'] }
const FIRST = 40 // a long view opens on this many; Show all has the rest, and Find always looks at everyone
const firstOf = n => String(n || '').split(' ')[0]
const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`
const NONE = { status: 'all', step: 'all', leader: 'all', q: '' }

// The view he picked last, on this device.
const KEY = 'ohvara-team-view'
const lastView = () => { try { const v = localStorage.getItem(KEY); return VIEWS.some(([k]) => k === v) ? v : null } catch { return null } }
const keepView = v => { try { localStorage.setItem(KEY, v) } catch { /* private window: it opens on the needy one again */ } }

// people = teamPeople() from the Team page. tr = useTracker(): the steps. When a team has none (an agency), or they didn't load, it's one plain list of the agents.
// admin = Brayden on our team (P1285); extra = the parts of a person's page only he has.
export default function Agents({ people, roster = null, tr, pw = 'this month', house = true, api, ll, listen, act, onChange, admin = false, extra = null, real = false, phone = false }) {
  const loc = useLocation(), nav = useNavigate()
  const asked = new URLSearchParams(loc.search).get('person')
  const [viewPick, setView] = useState(lastView)
  const [f, setF] = useState(NONE)
  const [full, setFull] = useState(false)
  const [filters, setFilters] = useState(false) // phone: step and leader
  const [missing, setMissing] = useState(false) // only the numbers without a name
  const [picked, setPicked] = useState(null)
  const [sub, setSub] = useState('month') // P1289: the time "Submitted in Eterna" shows, on the card and on the rows
  const [more, setMore] = useState(false) // "38 more from Eterna"
  const lists = useRef(null) // where the people from Eterna begin
  const [link, setLink] = useState(asked) // a new link while someone's page is open shows the linked person
  if (link !== asked) { setLink(asked); if (asked) setPicked(null) }
  const turns = useTurns() // P1300: what waits for a leader. An admin sees everybody's, a leader their own.
  const asks = useTrackerAsks() // P1233: open questions, on the row and first on the person's page
  const athena = useAthena().data
  const marks = asks.on ? asks.marks : athena?.unconfirmed || {}
  const reload = () => Promise.all([tr.on && tr.reload(), turns.reload(), roster?.load?.(), onChange?.()]) // what waits for a leader changes with every step
  const { busy, run } = useRun(reload, real), note = useNote()
  const d = tr.data
  const steps = tr.on && !!d
  if (tr.on && !d && !tr.error) return <section className="fx-tile t59-sec" data-tab="agents"><LogoWait h={260} onRetry={tr.reload} /></section>

  const rules = withRules(d?.rules)
  const split = splitPeople(people)
  const openId = picked || asked
  const who = findOne(people, openId)
  // P1289: everybody Eterna has. e.people came in by themselves: they have their own rows below the team's, and count nowhere.
  const e = steps ? readEterna(d.eterna, rules) : null, subs = hasSubs(e), quiet = quietLists(e), them = who ? null : quietOne(e, openId)
  // a link to one person opens on their view, without changing what he picked
  const view = !steps ? 'all' : viewPick || (asked && (who?.view || (them && 'lic'))) || neediest(split)
  const setOpen = id => { setPicked(id); if (!id && asked) { const q = new URLSearchParams(loc.search); q.delete('person'); nav(`${loc.pathname}?${q}`, { replace: true, state: loc.state }) } }
  const set = p => setF(x => ({ ...x, ...p }))
  const pickView = k => { setView(k); keepView(k); setFull(false); setF(x => ({ ...x, status: 'all', step: 'all' })) }
  const list = steps ? split[view] : people
  const nameless = list.filter(p => p.needsName)
  const only = missing && nameless.length > 0
  const finding = !!f.q.trim()
  const counts = countPeople(list)
  const from = only && !finding ? nameless : people
  const groups = !steps ? [['all', 'Agents', filterPeople(from, f)]] : VIEWS.map(([k, label]) => [k, label, filterPeople(from.filter(p => p.view === k), f)]).filter(([k, , l]) => (finding ? l.length : k === view))
  const inEterna = finding ? findQuiet(e, f.q) : []
  const found = groups.reduce((n, [, , l]) => n + l.length, 0) + inEterna.length
  const at = d?.imports?.contracting?.at, old = at ? daysSince(at) : null, auto = d?.imports?.contracting?.door, isOld = old > rules.stale_import || (auto && isStale(at))
  const age = steps && (at || rules.eterna !== false) && <p className={`t30-age${isOld ? ' is-old' : ''}`} data-eterna-age={old ?? ''}>{at && auto ? <>Eterna, updated {whenWord(at)}{isOld && <b className="t23-old"> · over a day old</b>}</> : at ? <>Eterna data as of {shortDate(at)}{isOld && <b className="t23-old"> · {old} days old</b>}</> : 'No Eterna data yet'}</p>
  const filtered = f.status !== 'all' || f.step !== 'all' || f.leader !== 'all' || f.q || only
  const picks = steps && <>
    <Select className="t23-f" label="Step" value={f.step} onChange={step => set({ step })} search={false} options={[{ value: 'all', label: 'All steps' }, ...viewSteps(view).map(([value, label]) => ({ value, label }))]} />
    <Select className="t23-f" label="Leader" value={f.leader} onChange={leader => set({ leader })} options={[{ value: 'all', label: 'All leaders' }, ...(d.leaders || []).map(l => ({ value: l.id, label: l.id === d.me ? `${l.name} (you)` : l.name })), { value: 'none', label: 'Nobody yet' }]} />
  </>
  const bare = view === 'lic' && !finding && !filtered && quiet.near.length + quiet.more.length > 0 // the Eterna people show under the team, never inside a filter
  const accounts = people.filter(p => p.agent).length
  const does = {
    change: (id, c, done) => run(() => tr.api.change(id, c), done),
    waName: (key, name) => run(() => api.waName(key, name), `Saved. Discord shows ${name.trim().split(' ')[0]} within a minute`),
    waLink: (key, id, done) => run(() => api.waLink(key, id), done),
    // Joining: a number goes to the account it belongs to; two people without one become one row. P1278: one of them made an account and hasn't confirmed its
    // email yet = the two become one when they open the link we send there (yes = 'again': only that link).
    same: async (p, q, yes) => {
      // P1289: what Eterna has goes onto the row of the person on the team, never the other way round
      if (q.eterna) { await run(() => tr.api.same(q.id, p.row.id, yes === true), yes ? `One row now: ${p.name}` : `Two people: ${p.name} and ${q.name}`); return }
      const other = findOne(people, q.id)
      let to = yes === 'again' ? { id: q.to, email: q.waits } : null, sent = false
      const ok = await run(async () => {
        if (!to) { const r = await tr.api.same(p.id, q.id, yes); if (r?.waits) to = r }
        if (to) sent = await tr.api.portal.send(to.id).then(r => r?.sent !== false, () => false)
      }, () => (to ? sent && `Link sent to ${to.email}. Once it’s opened, they’re one row` : yes ? `One row now: ${q.name}` : `Two people: ${p.name} and ${q.name}`))
      if (ok && to && !sent) note.bad(`The email to ${to.email} didn’t go out. Tap Send it again in a minute.`)
      if (ok && yes && !to) setOpen(other?.id || q.id)
    },
    remove: act ? a => { setOpen(null); act.remove(a) } : null,
    lead: act ? (a, on) => { setOpen(null); act.lead(a, on) } : null,
    // P1289: somebody from Eterna is on the team's list from now on, or stays off it
    follow: q => run(() => tr.api.eterna.set(q.id, 'follow'), `${firstOf(q.name)} is on the list now`),
    off: async q => { if (await run(() => tr.api.eterna.set(q.id, 'off'), `${firstOf(q.name)} is off the list`)) setOpen(null) },
    quiet: p => run(() => tr.api.eterna.set(p.row.id, 'quiet'), `${firstOf(p.name)} is back under Eterna`),
  }
  const shown = who && e && { ...who, same: [...who.same, ...sameInEterna(who, e, people)].slice(0, 3) }
  const came = async show => {
    if (show) { pickView('lic'); setF(NONE); setMore(true) }
    await run(() => tr.api.eterna.seen())
    if (show) setTimeout(() => { lists.current?.scrollIntoView({ block: 'start', behavior: globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' }); lists.current?.focus({ preventScroll: true }) }, 60) // the line is gone by now, so the page has moved
  }

  return (
    <section className={`t23 t30t t44${phone ? ' is-phone' : ''}`} aria-label="Agents" data-tab="agents" data-view={view} data-people={people.length}>
      {steps && ll && <LeaderCallAsks ll={ll} real={real} onDone={tr.reload} />}
      {steps && <EternaAsk asks={d.door?.asks} busy={busy} onAnswer={(a, o) => { let r = null; return run(async () => { r = await tr.api.doorAsk(a.id, o?.id || null) }, () => (o ? `Got it. ${a.name} is ${o.name}` : r?.new ? `Got it. ${a.name} has their own row now` : a.which ? 'Got it. We left it out' : 'Got it. Not one of yours')) }} />}
      {steps && <UplineAsk asks={d.door?.uplines} busy={busy} onAnswer={(a, o) => run(() => tr.api.uplineAnswer(a.upline, o?.id || null), o ? `Got it. ${o.name} is their leader` : 'Got it. They stay with the team’s owner')} />}
      {steps && !admin && <HandbookAsk api={tr.api?.book} />}
      {steps && turns.on && <TurnsNeed t={turns} lines={notTheBots(admin ? turns.lines : turns.mine, d, rules)} card />}
      {steps && d.forms?.on && <FormsNeed people={d.people} rules={rules} onOpen={setOpen} />}
      {steps && d.paths && tr.api?.portal && <SendPages people={d.people} api={tr.api.portal} onOpen={setOpen} reload={tr.reload} />}
      {e?.came > 0 && tr.api?.eterna && <CameLine n={e.came} busy={busy} onShow={() => came(true)} onClose={() => came(false)} />}
      {steps && <TeamSaving />}
      {subs && <SubmittedCard e={e} people={people} left={(d.people || []).filter(p => p.out)} period={sub} onPeriod={setSub} onOpen={setOpen} phone={phone} />}
      <div className="fx-tile t30t-card">
        {steps && <div className="t30t-top">
          <div className="t30t-sw" role="tablist" aria-label="Agents">{VIEWS.map(([k, label]) => {
            const n = split[k].length, off = countPeople(split[k]).off
            return <button key={k} type="button" role="tab" aria-selected={view === k} onClick={() => pickView(k)} data-view-tab={k}>
              <b>{label}</b><span>{n} {n === 1 ? 'person' : 'people'}{off > 0 && <> · <em>{off} off track</em></>}</span></button>
          })}</div>
        </div>}
        {tr.on && tr.error && !d && <p className="t30-need" role="alert"><span>Their steps didn’t load, so this is just the list.</span><button type="button" onClick={tr.reload}>Try again</button></p>}
        {isOld && age}
        <div className="t30t-find">
          <label className="t23-search"><Search size={16} aria-hidden="true" /><input className="tp-input" type="search" placeholder="Find anyone" aria-label="Find anyone on the team" value={f.q} onChange={e => set({ q: e.target.value })} /></label>
          {phone && steps && <button type="button" className={`t44-fil${f.step !== 'all' || f.leader !== 'all' ? ' is-set' : ''}`} aria-expanded={filters} aria-label="Filter by step or leader" onClick={() => setFilters(o => !o)}><SlidersHorizontal size={17} aria-hidden="true" /></button>}
          <div className="t30t-counts" role="group" aria-label="Show">
            {counts.call > 0 && <button type="button" className="is-call" aria-pressed={f.status === 'call'} onClick={() => set({ status: f.status === 'call' ? 'all' : 'call' })} data-count="call"><i aria-hidden="true" /><b className="tm-mono">{counts.call}</b> <span>On a call</span></button>}
            {steps && COUNTS.map(k => (
              <button key={k} type="button" className={`is-${k}`} aria-pressed={f.status === k} onClick={() => set({ status: f.status === k ? 'all' : k })} data-count={k} aria-label={`${counts[k]} ${STATUS[k].word}`}>
                <i aria-hidden="true" /><b className="tm-mono">{counts[k]}</b> <span>{phone ? STATUS[k].word.replace(' Track', '') : STATUS[k].word}</span>
              </button>
            ))}
          </div>
          {!phone && picks}
        </div>
        {phone && filters && <div className="t30t-picks">{picks}</div>}

        {nameless.length > 0 && <p className="t30-need" data-missing={nameless.length}><span><b className="tm-mono">{nameless.length}</b> still {nameless.length === 1 ? 'needs' : 'need'} a name.</span>
          <button type="button" aria-pressed={only} onClick={() => setMissing(m => !m)}>{only ? 'Show everyone' : 'Show them'}</button></p>}
        <WaOnly people={people} api={api} />
        {roster?.err && <p className="tp-sub">The WhatsApp people didn’t load: {roster.err}</p>}
        {view === 'new' && !finding && <GroupStuck people={d?.people} rules={rules} />}

        {people.length === 0 ? <Empty title="Nobody here yet" sub="Tap Add to bring your first person on." />
          : found === 0 && !bare ? (list.length === 0 && !finding ? <Empty title={view === 'new' ? 'Nobody is getting licensed' : 'Nobody is licensed yet'} sub={view === 'new' ? 'New people show here by themselves, or tap Add.' : 'People move here by themselves once their NPN and fingerprints are done.'} />
            : <Empty title="Nobody matches" sub="Clear the search or filters to see everyone." />)
            : groups.map(([k, label, all]) => {
              const rows = full || finding ? all : all.slice(0, FIRST)
              return (
                <div key={k} data-view-list={k}>
                  {finding && steps && <h3 className="t30t-gh">{label}<span className="tm-mono">{all.length}</span></h3>}
                  {!phone && <div className={`t30t-r is-h is-${k}${subs && k === 'lic' ? ' has-sub' : ''}`} aria-hidden="true"><span>Person</span>{k !== 'all' && <span>Where it stands</span>}{HEADS[k].map(h => <span key={h}>{h}</span>)}{subs && k === 'lic' && <span>In Eterna, {whenOf(sub)}</span>}<i /></div>}
                  <ul className="t30-rows t23-list30">{rows.map(p => <Row key={p.id} p={p} view={k} rules={rules} house={house} phone={phone} pw={pw} mark={p.row && !p.leader && marks[p.row.id]} sub={subs && k === 'lic' ? { ...subOf(e, p.row?.id, sub), k: sub } : null} gone={!!e?.gone?.[p.row?.id]} twin={!!e && !p.same.length && sameInEterna(p, e, people).length > 0} onOpen={() => setOpen(p.id)} />)}</ul>
                  {rows.length < all.length && <button type="button" className="t30-all" onClick={() => setFull(true)}>Show all {all.length} people</button>}
                </div>
              )
            })}
        {inEterna.length > 0 && <div data-view-list="eterna"><h3 className="t30t-gh">From Eterna<span className="tm-mono">{inEterna.length}</span></h3><ul className="t30-rows t23-list30">{(full ? inEterna : inEterna.slice(0, FIRST)).map(p => <QuietRow key={p.id} p={p} e={e} period={sub} phone={phone} onOpen={() => setOpen(p.id)} />)}</ul>
          {!full && inEterna.length > FIRST && <button type="button" className="t30-all" onClick={() => setFull(true)}>Show all {inEterna.length} people</button>}</div>}
        {bare && <QuietLists near={quiet.near} more={quiet.more} open={more} onToggle={() => setMore(o => !o)} e={e} period={sub} phone={phone} onOpen={setOpen} first={FIRST} at={lists} />}
        {filtered && found > 0 && <button type="button" className="fx-pillbtn t23-clear" onClick={() => { setF(NONE); setMissing(false) }}>Show everyone</button>}
        {people.length > 0 && <p className="t30-foot">{plural(people.length, 'person').replace('persons', 'people')}, {accounts} with a portal account. Sales and AP are {pw}{subs ? ', from Ohvara and WhatsApp' : ''}.</p>}
        {!isOld && age}
      </div>

      <Part name="person" of={who?.row || who?.id} failed={again => <Drawer open={!!who} onClose={() => setOpen(null)} title={who?.name || ''}><PageError part sub="Everything else here still works." onRetry={again} /></Drawer>}>{() => <Person who={shown || who} d={d} rules={rules} asks={steps ? asks : null} reload={tr.reload} from={who?.row ? ll?.link?.sources?.[who.row.id] : null} busy={busy} api={tr.api} run={run} act={does} listen={listen} house={house} real={real} extra={extra} onClose={() => setOpen(null)} />}</Part>
      {e && <Part name="person from Eterna" of={them?.id}>{() => <EternaPerson q={them} e={e} rules={rules} api={tr.api} busy={busy} act={does} at={d.imports?.agent360?.door ? d.imports.agent360.at : null} real={real} onClose={() => setOpen(null)} />}</Part>}
    </section>
  )
}

// The forms bot sends the leader's own form itself. While it has a question about one, that's under Forms already, so it isn't here too.
const notTheBots = (lines, d, rules) => { const bot = new Set(d.forms?.on ? needsLeader(d.people, rules).filter(x => x.form?.tk === 'upline').map(x => x.id) : [])
  return bot.size ? lines.map(l => { const all = bot.has(l.person_id) ? l.all.filter(a => a.key !== 'upline') : l.all; return all.length === l.all.length ? l : all.length ? { ...l, all, top: all[0], more: all.length - 1 } : null }).filter(Boolean) : lines }

const Now = ({ a }) => (a ? <span className={`t30-now is-${a.status}`} data-live={a.status}><i aria-hidden="true" />{liveOf(a.status).word}</span> : <span className="t30-now is-none" title="No portal account">—</span>)

// Who, where it stands and why, then the view's own facts. A Team Leader has a tag and their numbers, never a status.
function Row({ p, view, rules, house, phone, pw, mark, sub = null, gone = false, twin = false, onOpen }) {
  const r = p.leader ? null : p.row
  const lead = p.leader ? leaderWord(p.agent || { leader: true }, house) : null
  const step = !r ? (p.needsName ? 'WhatsApp number' : p.agent ? '' : 'WhatsApp only') : view === 'lic' && r.step === 'npn' ? 'NPN done' : stepWord(r.step)
  const know = r?.know && !p.guess && r.know.tone !== 'quiet' ? r.know.text : null // P1245: how we know, and when
  const door = r && !p.guess ? readyWord(readyOf(r, rules)) : '', wait_ = ['none', 'wait'].includes(r?.know?.tone) // P1301: what's left before their next door. Somebody nobody can reach comes first
  const next = (wait_ && know) || door || know || (r?.next && !r.reason.includes(r.next.text) ? r.next.text : null)
  const x = view === 'new' && r ? licensingOf(r, rules) : null
  const wait = view === 'lic' && r ? waitingCarriers(r, rules).length : 0
  const close = p.row?.stats?.close
  const tag = p.same.length || twin ? 'Same person?' : p.needsName ? 'Needs a name' : p.guess ? 'Check this' : mark ? (mark === true ? 'Unconfirmed' : mark) : gone ? 'Gone from Eterna' : null
  const says = r?.says?.length && !p.guess ? `${firstOf(p.name)} says “${r.says[0].word}”` : null
  const reason = p.guess && r ? 'Nobody has confirmed their step' : says && r.status === 'on' ? says : p.reason
  const chapter = r?.course && r.step === 'studying'
  const small = [p.agent?.you && 'You', step, saidWord(r), view === 'all' && !p.leader && !p.agent?.you && 'Agent'].filter(Boolean).join(' · ')
  const facts = !phone ? null : view === 'new' ? (x ? [chapter ? dayOfCourse(r, rules) : x.course != null && `Course ${x.course}%`,
    x.exam !== 'Not yet' && !r.reason.startsWith(x.exam) && (/^(Passed|Retake|Not|No)/.test(x.exam) ? x.exam.replace('Not booked', 'Exam not booked').replace('No date', 'No exam date') : `Exam ${x.exam}`),
    !['Done', 'Booked'].includes(x.cutoff) && <b key="c" className={x.over ? 'is-bad' : ''}>{x.cutoff.replace(' over', ' past cutoff').replace(' left', ' to cutoff')}</b>] : [])
    : [p.agent && <Now key="n" a={p.agent} />, `${plural(p.sales, 'sale')}`, view === 'all' && plural(p.appts || 0, 'appt'), wait > 0 && `${plural(wait, 'carrier')} waiting`, close != null && `closes ${close}%`, p.row?.calls?.week?.calls != null && `${plural(p.row.calls.week.calls, 'call')} this week`, subWord(sub, sub?.k)]
  return (
    <li>
      <button type="button" className={`t30t-r is-${view}${sub ? ' has-sub' : ''}`} onClick={onOpen} data-person={p.id} data-status={p.status} {...(p.agent ? { 'data-agent': p.agent.agent_id } : p.numbers[0] ? { 'data-sender': p.numbers[0].sender_key } : null)}
        aria-label={`${p.name}${lead ? `, ${lead}` : ''}${step ? `, ${step}` : ''}. ${r ? `${STATUS[p.status].word}: ${reason}` : ''}${tag ? `. ${tag}` : ''}${view === 'new' ? '' : `. ${ap(p.ap)} AP, ${plural(p.sales, 'sale')} ${pw}`}${sub?.n ? `. Submitted ${subWord(sub, sub.k)}` : ''}`}>
        <span className="t30-p"><Avatar name={p.name} id={p.agent?.agent_id || p.row?.agent_id || p.id} />
          <span><b>{p.name}</b>{lead && <Chip tone="blue">{lead === 'Owner' ? 'Owner' : 'Leader'}</Chip>}{(small || tag) && <small>{small}{tag && <em className="t23-quiet">{small && ' · '}{tag}</em>}</small>}</span></span>
        {view !== 'all' && (p.leader ? (phone ? null : <span className="t44-none">—</span>)
          : <span className={`t30t-why is-${p.status}`}><span><i aria-hidden="true" />{reason}</span>{next && <small>{next}</small>}</span>)}
        {phone && view !== 'new' && <span className="t30-ap tp-money">{ap(p.ap)}</span>}
        {phone && chapter && view === 'new' && <span className="c34-row"><ChapterCell p={r} /></span>}
        {phone ? facts.some(Boolean) && <small className="t30t-facts">{facts.filter(Boolean).map((t, i) => <span key={i}>{i > 0 && ' · '}{t}</span>)}</small>
          : view === 'new' ? <>
            <span>{chapter ? <ChapterCell p={r} /> : x?.course == null ? '—' : <span className="t30t-bar"><i aria-hidden="true"><s style={{ width: `${x.course}%` }} /></i><span className="tm-mono">{x.course}%</span></span>}</span>
            <span>{x?.exam || '—'}</span><span className={x?.over ? 'is-bad' : x?.soon ? 'is-soon' : ''}>{x?.cutoff || '—'}{chapter && <small>{dayOfCourse(r, rules)}</small>}</span></>
            : <><Now a={p.agent} />
              {view === 'all' ? <span className="tm-mono">{p.appts ?? '—'}</span> : <><span className={wait ? '' : 't44-none'}>{wait ? `${wait} waiting` : '—'}</span><span className={`tm-mono${close == null ? ' t44-none' : ''}`}>{close != null ? `${close}%` : '—'}{p.row?.calls?.week?.calls != null && <small>{plural(p.row.calls.week.calls, 'call')} this week</small>}</span></>}
              <span className="tm-mono">{p.sales}</span><span className="t30-ap tp-money">{ap(p.ap)}</span>{sub && <SubCell s={sub} />}</>}
        <ChevronRight size={16} aria-hidden="true" className="t23-go" />
      </button>
    </li>
  )
}

// ── Add: the one way to bring someone on ───────────────────────────────────────────────────────────────────────────
export function AddButton({ items, onPick, phone, waiting = 0 }) {
  const [open, setOpen] = useState(false)
  const [shown, leaving] = useExit(open, 200)
  const box = useRef(null)
  useEffect(() => {
    if (!open || phone) return undefined
    const key = e => { if (e.key === 'Escape') setOpen(false) }
    const out = e => { if (!box.current?.contains(e.target)) setOpen(false) }
    window.addEventListener('keydown', key); window.addEventListener('pointerdown', out)
    return () => { window.removeEventListener('keydown', key); window.removeEventListener('pointerdown', out) }
  }, [open, phone])
  const pick = k => { setOpen(false); onPick(k) }
  const rows = items.map(([k, label, sub, Icon]) => <button key={k} type="button" role={phone ? undefined : 'menuitem'} className="fx-mrow" onClick={() => pick(k)} data-add={k}><Icon size={18} aria-hidden="true" /><span className="tp-grow"><b>{label}</b><small>{sub}</small></span></button>)
  return (
    <span className="t44-add" ref={box}>
      <button type="button" className="tp-primary fx-accent t65-invite" aria-haspopup={phone ? 'dialog' : 'menu'} aria-expanded={open} onClick={() => setOpen(o => !o)} data-add-open aria-label={`Add someone${waiting ? `, ${waiting} invites waiting` : ''}`}>
        <UserPlus size={16} aria-hidden="true" />Add{waiting ? <b className="t65-badge tm-mono" aria-hidden="true">{waiting}</b> : null}
      </button>
      {phone ? <BottomSheet open={open} onClose={() => setOpen(false)} label="Add someone"><div className="t44-sheet">{rows}</div></BottomSheet>
        : shown && <div className={`fx-menu t44-menu${leaving ? ' is-leaving' : ''}`} role="menu" aria-label="Add someone">{rows}</div>}
    </span>
  )
}

// What Add and the gear open. sheet = 'link' | 'add' | 'file' | 'xcel' | 'training' | 'rules' | 'need' | null (invite and the gear's own
// drawer are the Team page's).
export function AgentSheets({ sheet, setSheet, tr, ll, api, real, admin = false }) {
  const { busy, run } = useRun(tr.on ? tr.reload : async () => {}, real), note = useNote()
  const loc = useLocation(), nav = useNavigate(), box = new URLSearchParams(loc.search).get('need') // P1300: ?need=discord opens "What new people need" at that box
  const d = tr.data
  const to = (drop, set = {}) => { const q = new URLSearchParams(loc.search); drop.forEach(k => q.delete(k)); for (const [k, v] of Object.entries(set)) q.set(k, v); nav(`${loc.pathname}?${q}`, { replace: true, state: loc.state }) }
  const close = () => { setSheet(null); if (box) to(['need']) }
  const rules = withRules(d?.rules)
  const join = api?.joinLink ? <TeamJoinLink api={api} real={real} {...(ll?.link?.leader ? { name: 'Team link', who: 'For anyone ready for their own Ohvara account. They’re on the team right away.' } : null)} /> : null
  return <>
    {ll?.link?.leader ? <LeaderLinkSheet ll={ll} real={real} open={sheet === 'link'} onClose={close} onAdd={() => setSheet('add')}>{join}</LeaderLinkSheet>
      : <Drawer open={sheet === 'link'} onClose={close} center title="Sign-up link" sub="Anyone who joins from it is on your team">{join}</Drawer>}
    {d && <>
      <AddPerson open={sheet === 'add'} busy={busy} onClose={close} portal={!!(d.paths && tr.api?.portal)} onAdd={async (v, mail) => {
        let sent = null, id = null
        if (!await run(async () => { const r = await tr.api.add(v); id = r.id; if (mail) sent = (await tr.api.portal.send(r.id, mail)).sent !== false }, mail ? null : `${firstOf(v.name)} is on the list`)) return
        if (mail && sent) note('Added and sent. If they don’t see it, have them check Promotions or spam.')
        else if (mail) note.bad(`${firstOf(v.name)} is on the list, but the email didn’t go out. Try again on their page.`)
        close()
        if (mail && id) to(['need'], { ...(admin ? null : { tab: 'agents' }), person: id }) // P1300: their page is next, so you see what they see
      }} />
      <Training open={sheet === 'training'} rows={tr.rows.filter(r => !r.leader)} busy={busy} onClose={close} onTick={(p, came, day) => run(() => tr.api.change(p.id, { train: day, came }))} />
      <Rules key={sheet === 'rules' ? 'on' : 'off'} open={sheet === 'rules'} rules={rules} rows={tr.rows} admin={admin} real={real} busy={busy} onClose={close} paths={!!(d.paths && tr.api?.path)} own={!!d.own && !!tr.api?.own} onSave={async (p, w, o) => { if (await run(async () => { await tr.api.rules(p); if (w) await tr.api.path.rules(w); if (o) await tr.api.own.rules(o) }, 'Rules saved')) close() }} />
      {d.paths && tr.api?.need && <NeedRules key={`need-${sheet === 'need' || box ? 'on' : 'off'}${box || ''}`} open={sheet === 'need' || !!box} at={box} rules={rules} busy={busy} onClose={close}
        onSave={async (need, states) => { if (await run(async () => { const { course_link, ...rest } = need; if (Object.keys(rest).length) await tr.api.need(rest); if (course_link != null && tr.api.path) await tr.api.path.rules({ course_link }); if (Object.keys(states).length) await tr.api.rules(states) }, 'Saved. They see it on their page')) close() }} />}
      {admin && <TrackerImport open={sheet === 'file'} people={d.people} leaders={d.leaders} busy={busy} onClose={close} onSave={(kind, items) => run(() => tr.api.importSave(kind, items), `${items.length} ${items.length === 1 ? 'person' : 'people'} updated`)} />}
      {tr.api?.xcel && <XcelSheet open={sheet === 'xcel'} people={tr.rows.filter(r => !r.leader && viewOf(r) === 'new')} plan={tr.api.xcel} onClose={close} />}
    </>}
  </>
}

// The gear's rows for a team whose people have steps.
export const GearRows = ({ onPick, eterna = false, book = false, forms = false, need = null }) => (
  <ul className="t44-gear">
    {eterna && <li><button type="button" onClick={() => onPick('eterna')} data-gear="eterna"><CloudDownload size={19} aria-hidden="true" /><span className="tp-grow"><b>Eterna updates</b><small>The bot that keeps this list current</small></span><ChevronRight size={16} aria-hidden="true" /></button></li>}
    {eterna && <li><button type="button" onClick={() => onPick('pay')} data-gear="pay"><CircleDollarSign size={19} aria-hidden="true" /><span className="tp-grow"><b>Pay page</b><small>What agents’ deals should pay, and who has it</small></span><ChevronRight size={16} aria-hidden="true" /></button></li>}
    {forms && <li><button type="button" onClick={() => onPick('forms')} data-gear="forms"><FileCheck2 size={19} aria-hidden="true" /><span className="tp-grow"><b>Forms that fill themselves</b><small>The bot that fills in new agents’ forms</small></span><ChevronRight size={16} aria-hidden="true" /></button></li>}
    {book && <li><button type="button" onClick={() => onPick('book')} data-gear="book"><BookOpen size={19} aria-hidden="true" /><span className="tp-grow"><b>What Eterna Watcher knows</b><small>Where Athena’s answers about Eterna come from</small></span><ChevronRight size={16} aria-hidden="true" /></button></li>}
    {need && <li><button type="button" onClick={() => onPick('need')} data-gear="need"><MessageCircleQuestion size={19} aria-hidden="true" /><span className="tp-grow"><b>What new people need</b><small>{emptyWord(need)} · links, training times, states</small></span><ChevronRight size={16} aria-hidden="true" /></button></li>}
    <li><button type="button" onClick={() => onPick('rules')} data-gear="rules"><ListChecks size={19} aria-hidden="true" /><span className="tp-grow"><b>Status rules</b><small>When someone is On Track, Watch or Off Track</small></span><ChevronRight size={16} aria-hidden="true" /></button></li>
    <li><button type="button" onClick={() => onPick('training')} data-gear="training"><GraduationCap size={19} aria-hidden="true" /><span className="tp-grow"><b>Who came to training</b><small>Tick them off, day by day</small></span><ChevronRight size={16} aria-hidden="true" /></button></li>
  </ul>
)

// P1285: what only an admin's gear opens on our team's page: Eterna's bot, the Pay page, the forms bot and what Athena knows. The bell opens
// three of them by their address (?eterna=1, ?handbook=1, ?pay=1).
export function AdminSheets({ sheet: picked, setSheet, tr, real }) {
  const loc = useLocation(), nav = useNavigate(), q0 = new URLSearchParams(loc.search), asked = ['eterna', 'handbook', 'pay'].find(k => q0.get(k) === '1')
  const sheet = picked || (asked === 'handbook' ? 'book' : asked || null)
  const shut = () => { setSheet(null); if (asked) { const q = new URLSearchParams(loc.search); q.delete(asked); nav(`${loc.pathname}?${q}`, { replace: true, state: loc.state }) } }
  return <>
    {tr.api?.book && <HandbookDrawer open={sheet === 'book'} api={tr.api.book} onClose={shut} onEterna={tr.api?.door ? () => { shut(); setSheet('eterna') } : undefined} />}
    {tr.api?.door && <EternaDrawer open={sheet === 'eterna'} api={tr.api.door} onClose={shut} onMoved={tr.reload} />}
    {tr.api?.door && <PayAdminDrawer open={sheet === 'pay'} api={real ? PAY_ADMIN : SAMPLE_PAY_ADMIN} onClose={shut} />}
    {tr.api?.formsAdmin && <FormsDrawer open={sheet === 'forms'} api={tr.api.formsAdmin} onClose={() => { setSheet(null); tr.reload() }} />}
  </>
}
