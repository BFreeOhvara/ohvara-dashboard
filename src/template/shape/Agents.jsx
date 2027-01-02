import { useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { Ear, LifeBuoy, Link2, Mail, RotateCcw, Search, Square } from 'lucide-react'
import Old from '../Agents1244'
import { useNote } from '../kit'
import { usePagesWait } from '../pagesLater1302.js'
import { TeamSaving } from '../Saving1240'
import { Select } from '../Select'
import { SendPages } from '../SendPages1300'
import { Turn } from '../Turns1300'
import { useTeamSaving } from '../useSaving1240'
import { useTurnPlaces, useTurns } from '../useTurns1300'
import { WaOnly } from '../WaOnly1282'
import { usePhone } from '../m/phone'
import { useTrackerAsks } from '../useTrackerAsks1233'
import { carriersWord, findQuiet, quietLists, readEterna, sameInEterna, stageWord, standsOf, subOf } from '../../lib/eterna1289.js'
import { needsLeader } from '../../lib/forms1239.js'
import { notTheBots } from '../notTheBots1302.js'
import { ap, liveOf, teamTotals } from '../../lib/team1120'
import { licensingOf } from '../../lib/team1230'
import { filterPeople } from '../../lib/team1244.js'
import { readyOf, readyWord } from '../../lib/ready1301.js'
import { stepWord, withRules } from '../../lib/tracker1223.js'
import { Av, Tag } from './bits'
import { Opens, Ringing, Row, Thing } from './people'
import { WAY, wayOf } from './tones.js'
import { Btn, Card, Pick } from './ui'

// P1302 — Agents, the same way as Clients: the numbers on top are the tabs (who needs you, who's getting started, who sells, and what they sold, which opens the
// Leaderboard), and the blue one is the one list below. Each thing that waits on the leader is a row, and its buttons open under the row you tap. A line opens
// that person (?person=, today's own page about them). Whoever Eterna brought in and isn't on the list yet is in Getting started, under From Eterna (P1289),
// and ?show=eterna is only them: that's where the bell goes. A line also says what's left before that person's next door (P1301).
const TAB = { need: 'need', name: 'need', start: 'start', new: 'start', eterna: 'start', sell: 'sell', lic: 'sell', call: 'sell' } // ?show=, today's words too
const FIRST = 10
const WORDS = { need: ['These need you', 'Tap one and what to do opens under it'], start: ['Getting started', 'From their license to their first sale'], sell: ['Selling', 'Who sold the most this month is on top'] }
const DOES = { call: 'Answer', fill: 'Fill it in', seen: 'See it', who: 'Tell us', tick: 'Tick it off', form: 'Do it', person: 'See it' }
const FORM = { check: ['is filled in. Look it over', 'Look it over'], hand: 'needs you to do it', ask: 'has a few questions only you can answer' }
const many = (n, one, more) => `${n.toLocaleString('en-US')} ${n === 1 ? one : more}`

export default function Agents({ t, page, ll, listen, act }) {
  const phone = usePhone(), go = useNavigate(), loc = useLocation(), marks = useTrackerAsks().marks, [q, setQ] = useState(''), [who, setWho] = useState('all'), [full, setFull] = useState(null)
  const d = t.tr.data, rules = withRules(d?.rules), e = d ? readEterna(d.eterna, rules) : null, near = quietLists(e), quiet = [...near.near, ...near.more]
  const at = new URLSearchParams(loc.search), show = at.get('show'), tab0 = TAB[show] || null, part = show === 'eterna' ? 'eterna' : show === 'call' ? 'call' : at.get('part') || 'all', find = q.trim()
  const turns0 = useTurns(), turns = turns0.on && d ? { ...turns0, mine: notTheBots(turns0.mine, d, rules) } : turns0, forms = d?.forms?.on ? needsLeader(d.people, rules) : [], canSend = !!d?.paths && !!t.tr.api?.portal, pages = usePagesWait(d?.people, canSend), save = useTeamSaving().data
  const twin = p => !!e && sameInEterna(p, e, t.people).length > 0, ask = p => (p.same.length || twin(p) ? 'Is this the same person?' : p.needsName ? 'Add a name to track them' : p.guess ? 'Check which step they’re on' : null)
  const waits = new Set([...(turns.on ? turns.mine.map(l => l.person_id) : []), ...forms.map(f => f.id)]), rest = t.people.filter(p => !waits.has(p.id)), off = rest.filter(p => p.status === 'off'), odd = rest.filter(p => p.status !== 'off' && ask(p)), watch = rest.filter(p => p.status === 'watch' && !ask(p))
  const started = t.people.filter(p => p.view === 'new' && !p.leader), sells = t.people.filter(p => !started.includes(p)).sort((a, b) => b.ap - a.ap || a.name.localeCompare(b.name)), calls = sells.filter(p => p.call).length
  const n = { need: (turns.on ? turns.mine.length : 0) + forms.length + off.length + odd.length + watch.length + (pages ? 1 : 0) + (save?.n ? 1 : 0), start: started.length + quiet.length, sell: sells.length }
  const tab = tab0 || (n.need ? 'need' : n.start ? 'start' : 'sell'), month = teamTotals(t.everyone, 'month')
  const set = (k, v) => { const s = new URLSearchParams(loc.search); for (const x of ['person', 'part', 'show']) s.delete(x); s.set('show', k); if (v && v !== 'all') s.set('part', v); return `/team?${s}` }
  const open = p => { const s = new URLSearchParams(loc.search); s.set('person', p.id || p); go(`/team?${s}`) }
  const led = l => filterPeople(l, { status: 'all', step: 'all', leader: who, q: '' }), parts = WAY.slice(0, 3).map(([k, word], i) => [k, word === 'Test and fingerprints' ? 'Test' : word, led(started).filter(p => wayOf(p) === i)])
  const list = find ? filterPeople(t.people, { status: 'all', step: 'all', leader: 'all', q: find }) : tab === 'start' ? (part === 'eterna' ? [] : parts.find(([k]) => k === part)?.[2] || led(started)) : tab === 'sell' ? led(sells).filter(p => part !== 'call' || p.call) : []
  const theirs = find ? findQuiet(e, find) : tab === 'start' && who === 'all' && ['all', 'eterna'].includes(part) ? quiet : [], all = [...list, ...theirs], key = `${tab}|${part}`, rows = full === key || find ? all : all.slice(0, FIRST)
  const [h, line] = find ? [`${all.length || 'Nobody'} ${all.length === 1 || !all.length ? 'matches' : 'match'}`, null] : WORDS[tab], seg = find ? [] : tab === 'start' ? [['all', 'Everyone', led(started).length + (who === 'all' ? quiet.length : 0)], ...parts.map(([k, w, l]) => [k, w, l.length]), ...(quiet.length ? [['eterna', 'From Eterna', quiet.length]] : [])] : tab === 'sell' && calls ? [['all', 'Everyone', led(sells).length], ['call', 'On a call now', calls]] : []
  return <>
    {/* today's list is hidden (team.css); the page about one person and their pop-ups stay its own */}
    <div className="nw-old-agents"><Old people={t.people} roster={t.roster} tr={t.tr} pw="this month" house={t.house} api={t.api} ll={ll} listen={listen} real={page.real} phone={phone} onChange={page.refresh} act={act} /></div>
    <div className="nw-stats is-4" role="group" aria-label="Your team in numbers" data-pieces="">
      <Pick color="red" title="Need you" fig={n.need} small={t.off.length ? `${t.off.length} off track` : n.need ? 'Start at the top' : 'Nothing right now'} on={!find && tab === 'need'} to={set('need')} data-stand-of="need" />
      <Pick color="blue" title="Getting started" fig={n.start} small={started.length ? parts.filter(x => x[2].length).slice(0, 2).map(([k, , l]) => `${l.length} ${{ study: 'studying', test: 'at the test', contract: 'contracting' }[k]}`).join(', ') || `${started.length} on their way` : quiet.length ? 'From Eterna' : 'Nobody right now'} on={!find && tab === 'start'} to={set('start')} data-stand-of="start" />
      <Pick color="green" title="Selling" fig={n.sell} small={calls ? `${calls} on a call now` : 'Nobody on a call now'} on={!find && tab === 'sell'} to={set('sell')} data-stand-of="sell" />
      <Pick away title="Sold this month" fig={ap(month.ap)} small={many(month.sales, 'sale', 'sales')} to="/team?tab=board&period=month" data-stand-of="sold" />
    </div>
    <Card title={h} sub={line} className="nw-people" data-people={find ? 'find' : tab}
      aside={<div className="nw-filter">
        {d && !find && tab !== 'need' && <Select className="nw-sel" label="Leader" value={who} onChange={setWho} options={[{ value: 'all', label: 'Every leader' }, ...(d.leaders || []).map(l => ({ value: l.id, label: l.id === d.me ? `${l.name} (you)` : l.name })), { value: 'none', label: 'Nobody has them' }]} />}
        <label className="fx-find nw-find"><Search size={17} aria-hidden="true" /><input type="search" aria-label="Find anyone on the team" placeholder="Find anyone" autoComplete="off" spellCheck={false} value={q} onChange={x => setQ(x.target.value)} /></label>
      </div>}>
      {seg.length > 0 && <nav className="nw-parts nw-tabs" aria-label="Show only">{seg.map(([k, w, c]) => <button key={k} type="button" className={`nw-tabi${part === k || (k === 'all' && !seg.some(s => s[0] === part)) ? ' is-on' : ''}`} aria-pressed={part === k} onClick={() => go(set(k === 'eterna' ? 'eterna' : k === 'call' ? 'call' : tab, ['eterna', 'call'].includes(k) ? null : k), { replace: true })} data-part={k}>{w}<small>{c}</small></button>)}</nav>}
      {tab === 'need' && !find ? <Need {...{ turns, forms, off, odd, watch, ask, open, n: n.need, full: full === key, more: () => setFull(key) }}
        send={canSend && <SendPages people={d.people} api={t.tr.api.portal} onOpen={open} reload={t.tr.reload} Line={PagesLine} />} /> : <>
        {part === 'eterna' && <p className="nw-quiet nw-say">They count on your team once you put them on the list. Their AP is what Eterna has.</p>}
        <ul className="nw-rows">{rows.map(p => (theirs.includes(p) ? <Theirs key={p.id} p={p} e={e} phone={phone} onOpen={() => open(p)} /> : <Person key={p.id} p={p} rules={rules} listen={listen} ask={ask(p)} mark={!p.leader && marks?.[p.row?.id]} gone={!!e?.gone?.[p.row?.id]} onOpen={() => open(p)} />))}
          {tab === 'sell' && !find && part === 'all' && <WaOnly people={t.people} api={t.api} Line={WaLine} />}</ul>
        {all.length > rows.length && <button type="button" className="nw-more nw-foot" onClick={() => setFull(key)} data-people-all>See all {all.length}</button>}
        {!all.length && <div className="nw-none"><b>{find ? 'Nobody matches' : 'Nobody here'}</b><p>{find ? 'Try another name.' : tab === 'start' ? 'Somebody you add shows here until their first sale.' : 'Somebody shows here once they’re licensed.'}</p></div>}
      </>}
    </Card>
  </>
}

// Who needs a leader, in the order to do it: what somebody asked or waits for, forms, who's slipping, pages to send, policies to save, then who to keep an eye on.
function Need({ turns, forms, off, odd, watch, ask, open, n, full, more, send }) {
  const note = useNote(), to = useTurnPlaces(), [last, setLast] = useState(null)
  const people = (l, tone, word, go, line) => l.map(p => b => <Row key={p.id} name={p.name} tone={tone} line={line(p)} chip={word && [tone, word]} onOpen={() => open(p)} data-person={p.id} data-status={p.status}><Btn blue={b} onClick={() => open(p)}>{go}</Btn></Row>)
  const rows = [
    ...(turns.on ? turns.mine : []).map(l => b => { const hot = ['stuck', 'no'].includes(l.top.kind); return <Opens key={`t${l.person_id}`} name={l.name} tone={hot ? 'red' : 'yellow'} title={l.name} line={`${l.top.text}${l.more ? `, and ${l.more} more` : ''}`} go={hot ? 'Help them' : DOES[l.top.do] || 'See it'} blue={b} data-turn-row={l.person_id}><Turn key={l.top.key} l={l} t={turns} to={to} onDone={setLast} /></Opens> }),
    ...forms.map(f => b => <Row key={`f${f.id}${f.key}`} name={f.name} tone="yellow" line={`${f.form.short || f.form.name} ${Array.isArray(FORM[f.kind]) ? FORM[f.kind][0] : FORM[f.kind]}`} onOpen={() => open(f.id)} data-need-form={`${f.key}:${f.kind}`}><Btn blue={b} onClick={() => open(f.id)}>{f.kind === 'check' ? 'Look it over' : f.kind === 'ask' ? 'Answer' : 'Do it'}</Btn></Row>),
    ...people(off, 'red', 'Off track', 'Help them', p => p.reason),
    ...people(odd, 'yellow', null, 'Tell us', ask),
  ], calm = people(watch, 'yellow', 'Keep an eye on', 'See why', p => p.reason), all = [...rows, ...calm], shown = full ? all : all.slice(0, FIRST)
  return <>
    {last && <p className="nw-undo" role="status"><span>{last.text}</span><Btn icon={RotateCcw} disabled={turns.busy} onClick={async () => { if (await turns.run(api => api.undo(last.id, last.key), note, 'Put back on the list')) setLast(null) }} data-turn-undo>Undo</Btn></p>}
    <ul className="nw-rows nw-needs">{shown.map((r, i) => r(i === 0))}{send}<TeamSaving Line={SaveLine} /></ul>
    {all.length > shown.length && <button type="button" className="nw-more nw-foot" onClick={more} data-people-all>See all {all.length}</button>}
    {!n && <div className="nw-none"><b>Nobody needs you</b><p>Everybody is where they should be. When somebody gets stuck, they’re here first.</p></div>}
  </>
}
const PagesLine = ({ n, send, later }) => <Opens icon={Mail} tone="yellow" title={`${n} ${n === 1 ? 'person doesn’t' : 'people don’t'} have their page yet`} line="It shows them what’s next, one step at a time" go="Send it" data-no-page={n}><p className="nw-quiet">Anyone who signs up gets theirs by itself. For everybody else, you decide.</p><div className="nw-do"><Btn blue onClick={send} data-pages-open>{n === 1 ? 'Send their page' : 'Send everybody their page'}</Btn><Btn onClick={later} data-pages-later>Not now</Btn></div></Opens>
const SaveLine = ({ n, title, line, open }) => <Thing icon={LifeBuoy} tone={n ? 'red' : 'gray'} title={title} line={line} go={n ? 'Save them' : 'See it'} onClick={open} data-saving="team" />
const WaLine = ({ n, copy, copied, whose }) => <Thing icon={Link2} title={`${n} ${n === 1 ? 'sells' : 'sell'} in WhatsApp only`} line={`With an account they can submit their deals here. Send them ${whose} team’s sign-up link`} go={copied ? 'Copied' : 'Copy the link'} onClick={copy} data-wa-only={n} />

// One person: how far they are, one sentence about what's going on, a call right now, and what they sold.
function Person({ p, rules, listen, mark, gone, ask, onOpen }) {
  const r = p.leader ? null : p.row, x = p.view === 'new' && r ? licensingOf(r, rules) : null, a = p.agent, on = a && ['call', 'dialing', 'available'].includes(a.status), mine = a?.call && listen.on?.callId === a.call.id, way = wayOf(p), starting = p.view === 'new' && !p.leader
  const step = p.leader ? (a?.you ? 'You' : 'Team Leader') : p.needsName ? 'Only a WhatsApp number' : r ? stepWord(r.step) : a ? 'Agent' : 'In the team WhatsApp, no account yet'
  const course = x && (x.exam && /^(Passed|Retake|Not booked|No date)/.test(x.exam) === false && x.exam !== 'Not yet' ? `Exam ${x.exam}` : x.course != null && x.course < 100 ? `Course ${x.course}%` : null)
  const door = r && !p.guess ? readyOf(r, rules) : null, color = { off: 'red', watch: 'yellow' }[p.status]
  const why = ask ? ['yellow', ask] : color && p.reason ? [color, p.reason] : mark ? ['yellow', mark === true ? 'Unconfirmed' : mark] : gone ? ['gray', 'Gone from Eterna'] : door?.ok ? ['green', readyWord(door)] : null, plain = [course, door && !door.ok && readyWord(door)].filter(Boolean).join('. ') || (starting ? '' : p.sales > 0 ? `${p.sales} ${p.sales === 1 ? 'sale' : 'sales'} this month` : p.ap > 0 ? '' : 'No sale yet this month')
  return (
    <li className="nw-row nw-person" data-person={p.id} data-status={p.status}>
      <button type="button" className="nw-cover tp-bare" onClick={onOpen} aria-label={`Open ${p.name}. ${step || ''}${why ? `. ${why[1]}` : ''}`} />
      <Av name={p.name} color={color || (p.status === 'none' ? 'gray' : 'green')} />
      <span className="nw-row-t"><b>{p.name}</b><small>{step}</small></span>
      {starting ? <span className="nw-way"><i aria-hidden="true">{WAY.map((w, i) => <i key={w[0]} className={i <= way ? 'is-in' : ''} />)}</i><small>{WAY[way][1]}</small></span> : <span className="nw-rnow">{on && (a.status === 'call' ? <Ringing word="on a call" /> : <span className={`nw-live is-${a.status}`}><i aria-hidden="true" />{liveOf(a.status).word}</span>)}
        {a?.call?.can_listen && (mine ? <Btn icon={Square} onClick={() => listen.stop()}>Stop</Btn> : <Btn icon={Ear} disabled={listen.busy} onClick={() => listen.start(a)} aria-label={`Listen to ${p.name}`}>Listen</Btn>)}</span>}
      <span className={`nw-why is-${p.status}`}>{why && <Tag color={why[0]}>{why[1]}</Tag>}{plain && (!why || why[0] !== 'gray') && !(why && !starting) && <small data-left={door?.door}>{plain}</small>}</span>
      <span className="nw-num nw-ap">{!starting || p.ap > 0 ? ap(p.ap) : ''}</span>
    </li>
  )
}

// Somebody Eterna has who isn't on the list yet: the same line, without a status. Nobody judges them before they're on it.
function Theirs({ p, e, phone, onOpen }) {
  const w = standsOf(p), cars = carriersWord(p), s = subOf(e, p.id, 'month'), why = [w.word, w.small !== cars && w.small].filter(Boolean).join(', ')
  return (
    <li className="nw-row nw-person is-theirs" data-person={p.id} data-quiet={p.gone ? 'gone' : 'in'}>
      <button type="button" className="nw-cover tp-bare" onClick={onOpen} aria-label={`Open ${p.name}, from Eterna. ${stageWord(p)}. ${why}`} />
      <Av name={p.name} color="gray" />
      <span className="nw-row-t"><b>{p.name}</b><small>From Eterna</small></span>
      <span className="nw-way"><small>{[stageWord(p), phone && cars].filter(Boolean).join(', ')}</small></span>
      <span className="nw-why"><small>{[why, !phone && cars].filter(Boolean).join('. ')}</small></span>
      <span className="nw-num nw-ap">{s.n > 0 ? ap(s.ap) : ''}</span>
    </li>
  )
}
