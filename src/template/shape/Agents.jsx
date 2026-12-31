import { useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { ChevronRight, Ear, Search, SlidersHorizontal, Square } from 'lucide-react'
import Old from '../Agents1244'
import { Avatar, Chip } from '../kit'
import { Select } from '../Select'
import { usePhone } from '../m/phone'
import { useTrackerAsks } from '../useTrackerAsks1233'
import { carriersWord, findQuiet, quietLists, readEterna, sameInEterna, stageWord, standsOf, subOf } from '../../lib/eterna1289.js'
import { ap, liveOf } from '../../lib/team1120'
import { licensingOf } from '../../lib/team1230'
import { filterPeople, viewSteps } from '../../lib/team1244.js'
import { stepWord, withRules } from '../../lib/tracker1223.js'
import { Btn, Card } from './ui'

// P1293 — everybody on the team in one list, who needs a leader first. Today it's two tabs inside a tab, three counts to tap and two
// pickers. Here off track is on top without tapping anything, and a line opens that person (?person=, today's own page about them).
// Whoever Eterna brought in and nobody follows yet is the last group (P1289); ?show=eterna is only them, and that's where the bell goes.
const GROUPS = [['off', 'Off track'], ['watch', 'Keep an eye on'], ['none', 'Not tracked yet'], ['on', 'On track'], ['lead', 'Team Leaders']]
const SHOW = [['all', 'Everyone'], ['new', 'Getting licensed'], ['lic', 'Licensed'], ['call', 'On a call now'], ['name', 'Needs a name']]
const FIRST = 8, FEW = 5, CALM = { step: 'all', leader: 'all' }
const fits = { all: () => true, new: p => p.view === 'new', lic: p => p.view === 'lic', call: p => p.call, name: p => p.needsName, eterna: () => false }

export default function Agents({ t, page, ll, listen, act }) {
  const phone = usePhone(), go = useNavigate(), loc = useLocation(), marks = useTrackerAsks().marks, [q, setQ] = useState(''), [f, setF] = useState(CALM), [more, setMore] = useState(false), [full, setFull] = useState(false)
  const d = t.tr.data, rules = withRules(d?.rules), e = d ? readEterna(d.eterna, rules) : null, near = quietLists(e), quiet = [...near.near, ...near.more], options = quiet.length ? [...SHOW, ['eterna', 'From Eterna']] : SHOW
  const at = new URLSearchParams(loc.search), show = options.some(([k]) => k === at.get('show')) ? at.get('show') : 'all', find = q.trim(), narrowed = show !== 'all' || f.step !== 'all' || f.leader !== 'all'
  const list = filterPeople(t.people, { status: 'all', step: f.step, leader: f.leader, q: find }).filter(fits[show]), theirs = narrowed && show !== 'eterna' ? [] : find ? findQuiet(e, find) : quiet, few = show === 'all' && !find && theirs.length > FEW + 2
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
    <Card className="nw-people" aria-label="Everyone on the team">
      <div className="nw-filter">
        <label className="fx-find nw-find"><Search size={16} aria-hidden="true" /><input type="search" aria-label="Find anyone on the team" placeholder="Find anyone" autoComplete="off" spellCheck={false} value={q} onChange={e => setQ(e.target.value)} /></label>
        {phone ? <Btn className={`is-icon${narrowed ? ' is-on' : ''}`} aria-label="Show only some people" aria-expanded={more} onClick={() => setMore(o => !o)}><SlidersHorizontal size={17} aria-hidden="true" /></Btn> : pick}
      </div>
      {phone && more && <div className="nw-filter is-more">{pick}</div>}
      {!phone && list.length + theirs.length > 0 && <div className="nw-cols" aria-hidden="true"><span>Agent</span><span>Where they stand</span><span>Right now</span><span>AP this month</span></div>}
      {GROUPS.map(([k, title]) => {
        const all = list.filter(p => p.status === k), cut = k === 'on' && !full && !find && !narrowed && all.length > FIRST + 2, rows = cut ? all.slice(0, FIRST) : all
        return all.length > 0 && (
          <section key={k} className="nw-group" aria-label={title} data-team-group={k}>
            <h3 className="nw-kick">{title}<b>{all.length}</b></h3>
            <ul className="nw-rows">{rows.map(p => <Person key={p.id} p={p} rules={rules} listen={listen} mark={!p.leader && marks?.[p.row?.id]} gone={!!e?.gone?.[p.row?.id]} twin={!!e && sameInEterna(p, e, t.people).length > 0} onOpen={() => open(p)} />)}</ul>
            {cut && <button type="button" className="nw-more nw-all-link" onClick={() => setFull(true)}>See all {all.length}</button>}
          </section>)
      })}
      {theirs.length > 0 && (
        <section className="nw-group" aria-label="From Eterna, not followed yet" data-team-group="eterna">
          <h3 className="nw-kick">From Eterna, not followed yet<b>{theirs.length}</b></h3>
          <p className="nw-quiet">They count on your team once you follow them. Their AP is what Eterna has.</p>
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
  return (
    <li className="nw-row nw-person" data-person={p.id} data-status={p.status}>
      <button type="button" className="nw-cover tp-bare" onClick={onOpen} aria-label={`Open ${p.name}. ${step || ''}${why ? `. ${why}` : ''}`} />
      <Avatar name={p.name} id={a?.agent_id || r?.agent_id || p.id} />
      <span className="nw-row-t"><b>{p.name}{tag ? <Chip tone="warn">{tag}</Chip> : gone && <Chip tone="mute">Gone from Eterna</Chip>}</b>{step && <small>{step}</small>}</span>
      <span className={`nw-why is-${p.status}`}>{why}</span>
      <span className="nw-rnow">{on ? <span className={`nw-live is-${a.status}`}><i aria-hidden="true" />{liveOf(a.status).word}</span> : course}
        {a?.call?.can_listen && (mine ? <Btn icon={Square} onClick={() => listen.stop()}>Stop</Btn> : <Btn icon={Ear} disabled={listen.busy} onClick={() => listen.start(a)} aria-label={`Listen to ${p.name}`}>Listen</Btn>)}</span>
      <span className="nw-ap tp-money">{p.view === 'lic' || p.ap > 0 ? ap(p.ap) : ''}</span>
      <ChevronRight size={17} aria-hidden="true" className="nw-to" />
    </li>
  )
}

// Somebody Eterna has and nobody follows yet: the same line, without a status. Nobody judges them before a leader follows them.
function Theirs({ p, e, phone, onOpen }) {
  const w = standsOf(p), cars = carriersWord(p), s = subOf(e, p.id, 'month'), why = [w.word, w.small !== cars && w.small].filter(Boolean).join(' · ')
  return (
    <li className="nw-row nw-person is-theirs" data-person={p.id} data-quiet={p.gone ? 'gone' : 'in'}>
      <button type="button" className="nw-cover tp-bare" onClick={onOpen} aria-label={`Open ${p.name}, from Eterna. ${stageWord(p)}. ${why}`} />
      <Avatar name={p.name} id={p.id} />
      <span className="nw-row-t"><b>{p.name}</b><small>{[stageWord(p), phone && cars].filter(Boolean).join(' · ')}</small></span>
      <span className="nw-why">{why}</span>
      <span className="nw-rnow">{!phone && cars}</span>
      <span className="nw-ap tp-money">{s.n > 0 ? ap(s.ap) : ''}</span>
      <ChevronRight size={17} aria-hidden="true" className="nw-to" />
    </li>
  )
}
