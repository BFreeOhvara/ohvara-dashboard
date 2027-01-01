import { useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { Ear, Search, SlidersHorizontal, Square } from 'lucide-react'
import Old from '../Agents1244'
import { Select } from '../Select'
import { usePhone } from '../m/phone'
import { useTrackerAsks } from '../useTrackerAsks1233'
import { carriersWord, findQuiet, quietLists, readEterna, sameInEterna, stageWord, standsOf, subOf } from '../../lib/eterna1289.js'
import { ap, liveOf } from '../../lib/team1120'
import { licensingOf } from '../../lib/team1230'
import { filterPeople, viewSteps } from '../../lib/team1244.js'
import { readyOf, readyWord } from '../../lib/ready1301.js'
import { stepWord, withRules } from '../../lib/tracker1223.js'
import { Av, Dot, Tag } from './bits'
import { Ringing } from './people'
import { WAY, wayOf } from './tones.js'
import { Btn, Card, Stat } from './ui'

// P1296 — everybody on the team: how many are at each part of the way (tap one for only them), then one list, who needs a leader first. Off track is on top without tapping anything, and a line opens that person (?person=, today's own page about them).
// Whoever Eterna brought in and isn't on the list yet is the last group (P1289); ?show=eterna is only them, and that's where the bell goes.
// P1301: a line also says what's left before that person's next door, or that they're ready (lib/ready1301.js).
const GROUPS = [['off', 'Off track', 'red'], ['watch', 'Keep an eye on', 'gray'], ['none', 'Not tracked yet', 'gray'], ['on', 'On track', 'green'], ['lead', 'Team Leaders', 'blue']]
const SHOW = [['all', 'Everyone'], ['new', 'Getting licensed'], ['lic', 'Licensed'], ['call', 'On a call now'], ['name', 'Needs a name']]
const FIRST = 8, FEW = 5, CALM = { step: 'all', leader: 'all', way: null }
const fits = { all: () => true, new: p => p.view === 'new', lic: p => p.view === 'lic', call: p => p.call, name: p => p.needsName, eterna: () => false }

export default function Agents({ t, page, ll, listen, act }) {
  const phone = usePhone(), go = useNavigate(), loc = useLocation(), marks = useTrackerAsks().marks, [q, setQ] = useState(''), [f, setF] = useState(CALM), [more, setMore] = useState(false), [full, setFull] = useState(false)
  const d = t.tr.data, rules = withRules(d?.rules), e = d ? readEterna(d.eterna, rules) : null, near = quietLists(e), quiet = [...near.near, ...near.more], options = quiet.length ? [...SHOW, ['eterna', 'From Eterna']] : SHOW
  const at = new URLSearchParams(loc.search), show = options.some(([k]) => k === at.get('show')) ? at.get('show') : 'all', find = q.trim(), narrowed = show !== 'all' || f.step !== 'all' || f.leader !== 'all' || f.way != null
  const list = filterPeople(t.people, { status: 'all', step: f.step, leader: f.leader, q: find }).filter(fits[show]).filter(p => f.way == null || (f.way === 'off' ? p.status === 'off' : wayOf(p) === f.way)), theirs = narrowed && show !== 'eterna' ? [] : find ? findQuiet(e, find) : quiet, few = show === 'all' && !find && theirs.length > FEW + 2
  const open = p => { const s = new URLSearchParams(loc.search); s.set('person', p.id); go(`/team?${s}`) }
  const pickShow = k => { const s = new URLSearchParams(loc.search); s.delete('person'); if (k === 'all') s.delete('show'); else s.set('show', k); setF(CALM); go(`/team?${s}`, { replace: true }) }
  const pick = <>
    <Select className="nw-sel" label="Show" value={show} search={false} onChange={pickShow} options={options.map(([value, label]) => ({ value, label }))} />
    {d && show !== 'eterna' && <Select className="nw-sel" label="Step" value={f.step} search={false} onChange={step => setF(x => ({ ...x, step }))} options={[{ value: 'all', label: 'Every step' }, ...viewSteps(show === 'new' || show === 'lic' ? show : 'all').map(([value, label]) => ({ value, label }))]} />}
    {d && show !== 'eterna' && <Select className="nw-sel" label="Leader" value={f.leader} onChange={leader => setF(x => ({ ...x, leader }))} options={[{ value: 'all', label: 'Every leader' }, ...(d.leaders || []).map(l => ({ value: l.id, label: l.id === d.me ? `${l.name} (you)` : l.name })), { value: 'none', label: 'Nobody has them' }]} />}
  </>
  return <>
    {/* today's list is hidden (team.css); its questions on top, the page about one person and their pop-ups stay its own */}
    <div className="nw-old-agents"><Old people={t.people} roster={t.roster} tr={t.tr} pw="this month" house={t.house} api={t.api} ll={ll} listen={listen} real={page.real} phone={phone} onChange={page.refresh} act={act} /></div>
    <Way people={t.people} on={f.way} onPick={way => setF(x => ({ ...CALM, way: x.way === way ? null : way }))} />
    <Card className="nw-people" aria-label="Everyone on the team">
      <div className="nw-filter">
        <label className="fx-find nw-find"><Search size={16} aria-hidden="true" /><input type="search" aria-label="Find anyone on the team" placeholder="Find anyone" autoComplete="off" spellCheck={false} value={q} onChange={e => setQ(e.target.value)} /></label>
        {phone ? <Btn className={`is-icon${narrowed ? ' is-on' : ''}`} aria-label="Show only some people" aria-expanded={more} onClick={() => setMore(o => !o)}><SlidersHorizontal size={17} aria-hidden="true" /></Btn> : pick}
      </div>
      {phone && more && <div className="nw-filter is-more">{pick}</div>}
      {!phone && list.length + theirs.length > 0 && <div className="nw-cols" aria-hidden="true"><span>Agent</span><span>How far</span><span>What’s going on</span><span>Right now</span><span>AP this month</span></div>}
      {GROUPS.map(([k, title, color]) => {
        const all = list.filter(p => p.status === k), cut = k === 'on' && !full && !find && !narrowed && all.length > FIRST + 2, rows = cut ? all.slice(0, FIRST) : all
        return all.length > 0 && (
          <section key={k} className="nw-group" aria-label={title} data-team-group={k}>
            <h3 className="nw-kick"><Dot color={color} />{title}<b>{all.length}</b></h3>
            <ul className="nw-rows">{rows.map(p => <Person key={p.id} p={p} rules={rules} listen={listen} mark={!p.leader && marks?.[p.row?.id]} gone={!!e?.gone?.[p.row?.id]} twin={!!e && sameInEterna(p, e, t.people).length > 0} onOpen={() => open(p)} />)}</ul>
            {cut && <button type="button" className="nw-more nw-all-link" onClick={() => setFull(true)}>See all {all.length}</button>}
          </section>)
      })}
      {theirs.length > 0 && (
        <section className="nw-group" aria-label="From Eterna, not on the list yet" data-team-group="eterna">
          <h3 className="nw-kick"><Dot color="gray" />From Eterna, not on the list yet<b>{theirs.length}</b></h3>
          <p className="nw-quiet">They count on your team once you put them on the list. Their AP is what Eterna has.</p>
          <ul className="nw-rows">{(few ? theirs.slice(0, FEW) : theirs).map(p => <Theirs key={p.id} p={p} e={e} phone={phone} onOpen={() => open(p)} />)}</ul>
          {few && <button type="button" className="nw-more nw-all-link" onClick={() => pickShow('eterna')} data-all-eterna>See all {theirs.length}</button>}
        </section>)}
      {!list.length && !theirs.length && <div className="nw-none"><b>Nobody matches</b><p>Try another name, or <button type="button" className="nw-link" onClick={() => { setQ(''); pickShow('all') }}>show everyone</button>.</p></div>}
    </Card>
  </>
}

function Person({ p, rules, listen, mark, gone, twin, onOpen }) {
  const r = p.leader ? null : p.row, x = p.view === 'new' && r ? licensingOf(r, rules) : null, a = p.agent, on = a && ['call', 'dialing', 'available'].includes(a.status), mine = a?.call && listen.on?.callId === a.call.id
  const step = p.leader ? (a?.you ? 'You' : null) : p.needsName ? 'Only a WhatsApp number' : r ? stepWord(r.step) : a ? 'Agent' : 'Sells in the team WhatsApp, no account yet'
  const tag = p.same.length || twin ? 'Same person?' : p.needsName ? 'Needs a name' : p.guess ? 'Check their step' : mark ? (mark === true ? 'Unconfirmed' : mark) : null, why = p.leader ? null : p.needsName ? 'Add a name to track them' : p.reason
  const course = x && (x.exam && /^(Passed|Retake|Not booked|No date)/.test(x.exam) === false && x.exam !== 'Not yet' ? `Exam ${x.exam}` : x.course != null && x.course < 100 ? `Course ${x.course}%` : null)
  const color = { off: 'red', watch: 'gray' }[p.status], way = wayOf(p), door = r && !p.guess ? readyOf(r, rules) : null
  return (
    <li className="nw-row nw-person" data-person={p.id} data-status={p.status}>
      <button type="button" className="nw-cover tp-bare" onClick={onOpen} aria-label={`Open ${p.name}. ${step || ''}${why ? `. ${why}` : ''}`} />
      <Av name={p.name} color={color || (p.status === 'none' ? 'gray' : p.leader ? 'blue' : 'green')} />
      <span className="nw-row-t"><b>{p.name}{tag ? <Tag color="yellow">{tag}</Tag> : gone && <Tag>Gone from Eterna</Tag>}</b></span>
      <span className="nw-way"><i aria-hidden="true">{WAY.map((w, i) => <i key={w[0]} className={i <= way ? 'is-in' : ''} />)}</i><small>{step || (p.leader ? 'Team Leader' : '')}</small></span>
      <span className={`nw-why is-${p.status}`}>{why && (color ? <Tag color={color}>{why}</Tag> : !door && why)}{door && (door.ok ? <Tag color="green">{readyWord(door)}</Tag> : <small data-left={door.door}>{readyWord(door)}</small>)}</span>
      <span className="nw-rnow">{on ? (a.status === 'call' ? <Ringing word="on a call" /> : <span className={`nw-live is-${a.status}`}><i aria-hidden="true" />{liveOf(a.status).word}</span>) : course}
        {a?.call?.can_listen && (mine ? <Btn icon={Square} onClick={() => listen.stop()}>Stop</Btn> : <Btn icon={Ear} disabled={listen.busy} onClick={() => listen.start(a)} aria-label={`Listen to ${p.name}`}>Listen</Btn>)}</span>
      <span className="nw-num nw-ap">{p.view === 'lic' || p.ap > 0 ? ap(p.ap) : ''}</span>
    </li>
  )
}

// Who's off track, and the four parts of the way. Everybody is in one of the four, so they add up to the number next to the title.
function Way({ people, on, onPick }) {
  const lost = people.filter(p => p.status === 'off')
  return (
    <div className="nw-ways" role="group" aria-label="How far everybody is" data-pieces="">
      <Stat one title="Off track" fig={lost.length} small={lost.length ? `${lost[0].name.split(' ')[0]}${lost.length > 1 ? ` and ${lost.length - 1} more` : ''} could use a message` : 'Everybody is where they should be'} aria-pressed={on === 'off'} onClick={() => onPick('off')} data-way="off" />
      {WAY.map(([k, word], i) => {
        const all = people.filter(p => wayOf(p) === i), off = all.filter(p => p.status === 'off').length, sum = all.reduce((t, p) => t + p.ap, 0)
        return <Stat key={k} title={word} fig={all.length} small={k === 'sell' ? `${ap(sum)} this month` : off ? `${off} off track` : 'nobody off track'} aria-pressed={on === i} onClick={() => onPick(i)} data-way={k} />
      })}
    </div>
  )
}

// Somebody Eterna has who isn't on the list yet: the same line, without a status. Nobody judges them before they're on it.
function Theirs({ p, e, phone, onOpen }) {
  const w = standsOf(p), cars = carriersWord(p), s = subOf(e, p.id, 'month'), why = [w.word, w.small !== cars && w.small].filter(Boolean).join(' · ')
  return (
    <li className="nw-row nw-person is-theirs" data-person={p.id} data-quiet={p.gone ? 'gone' : 'in'}>
      <button type="button" className="nw-cover tp-bare" onClick={onOpen} aria-label={`Open ${p.name}, from Eterna. ${stageWord(p)}. ${why}`} />
      <Av name={p.name} color="gray" />
      <span className="nw-row-t"><b>{p.name}</b></span>
      <span className="nw-way"><small>{[stageWord(p), phone && cars].filter(Boolean).join(' · ')}</small></span>
      <span className="nw-why">{why}</span>
      <span className="nw-rnow">{!phone && cars}</span>
      <span className="nw-num nw-ap">{s.n > 0 ? ap(s.ap) : ''}</span>
    </li>
  )
}
