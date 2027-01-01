import { useEffect, useMemo, useState } from 'react'
import { ArrowRight, Check, ChevronDown, Ear, ExternalLink, History, Link2, MessageSquare, Pencil, Phone, PhoneCall, RotateCcw, ShieldCheck, ShieldOff, Square, StickyNote, UserMinus, Users, X } from 'lucide-react'
import { Chip, Drawer } from './kit'
import { Select } from './Select'
import { timeOptions } from './selectOptions'
import { ago, ap, hrs, isOwnerRow, leaderActions, leaderWord, liveOf, onCallLine } from '../lib/team1120'
import { talkTime } from '../lib/dialer.js'
import { winWhen } from '../lib/team1183.js'
import { waNumber } from '../lib/team1230'
import { STEPS, STATUS, stepWord, stepIndex, nextStep, checklist, pathOf, daysSince, dayDate, shortDate, carrierState, waitingCarriers, wantsResult, failedExam, closeRateLow } from '../lib/tracker1223.js'
import { carWord } from '../lib/athena1224.js'
import { examLink, printsLink, stateCode } from '../lib/path1234.js'
import { missingFor } from '../lib/plan1246.js'
import { CONTRACT_CALL, howKnown, whyOpen } from '../lib/packet1301.js'
import { settles } from '../lib/trackerNotes1233.js'
import { saidWord } from '../lib/licensed1278.js'
import { PersonAsks } from './TrackerAsks1233'
import { CourseSection } from './Chapters1234'
import { TheirPortal, TheirWay } from './RecruitLead1246'
import { PersonTurns } from './Turns1300'
import { useTurns } from './useTurns1300'
import { PersonOwn } from './Own1245'
import { Part } from './Part1234'
import { EternaCalls } from './Eterna1237'
import { InEterna } from './EternaPeople1289'
import { SeePay } from './SeePay1286'
import { PersonSaving } from './Saving1240'
import { PersonForms } from './Forms1239'
import { dayList } from './days1244.js'

// P1244 — one person, one page. It was three drawers: the agent's (live status, Listen, numbers, leader and remove), the
// Tracker's (their step, what they need next, course, carriers, notes) and the WhatsApp person's (name, link, deals).
// Everything from all three is here once; a part only shows when there is something to say.
const CHECK_DAYS = dayList(true).slice(0, 30).map(x => ({ ...x, label: `Check ${/^To/.test(x.label) ? x.label.toLowerCase() : x.label}` }))
const firstOf = n => String(n || '').split(' ')[0]
// P1224: who said it and when, or the Eterna file it came from
const From = ({ c }) => (c.on ? <small className="t23-from">{c.src === 'leader' ? firstOf(c.by) : 'Eterna'}, {shortDate(c.on)}{c.file ? `. Eterna’s file says ${carWord(c.file.status)}` : ''}</small> : null)
const STATE_LINK = { exam_booked: examLink, fingerprints_booked: printsLink }
const stateLink = (p, j) => { const x = STATE_LINK[j.key](stateCode(p)); return { ...x, hint: x.hint || j.hint } }

// who = one of teamPeople()'s. d = the steps' data (rules, leaders, imports) or null. act = { change, same, waLink, waName,
// remove, lead }, each saves and reads again. listen = the page's Listen. extra = { keeps(who), account(who), pay(who) }: what only Brayden's page
// has (P1285): how they're keeping their policies, their Ohvara account, and their whole Pay page behind a reason. Null for a leader.
export default function Person({ who, d, rules, asks, reload, from, busy, api, run, act, listen, house = true, real, extra = null, onClose }) {
  const [asking, setAsking] = useState(null) // the item waiting for its date
  const [more, setMore] = useState(null)
  const [last, setLast] = useState(null), turns = useTurns() // P1300: what this person waits for their leader with
  if (who && last !== who.id) { setLast(who.id); setAsking(null); setMore(null) }
  if (!who) return <Drawer open={false} onClose={onClose} title="" />
  const { agent: a, row, numbers, leader } = who
  const p = leader ? null : row // Team Leaders have no steps to follow
  const first = firstOf(who.name)
  const change = (c, done) => act.change(row.id, c, done)
  const list = p ? checklist(p, rules) : null
  // P1246: a recruit with a portal has one list, the seven steps in it. The Tracker's own list and its Move button step aside.
  const portal = !!p?.portal && !!api?.portal && !p.out
  const ready = portal && missingFor(p, rules).length === 0
  // P1300: an agent who hasn't sold yet has the same steps on their Overview. Then that's the one list, like a recruit's.
  const onWay = !!p?.agent_now && !!p.way && p.step !== 'selling' && !!api?.portal && !p.out
  // P1289: already licensed and nobody made them a portal link yet, like most people from Eterna: their step and their numbers come first, the way in is at the end
  const lic = who.view === 'lic', mate = portal && lic && !p.path_link
  const result = !!p && wantsResult(p)
  const to = p ? nextStep(p.step) : null
  const left = list?.now.length || 0
  const asked = p && asks?.on ? asks.of(p.id).filter(q => !q.unsure).flatMap(settles) : [] // its button is in the question on top, not here again
  const tick = i => (i.date ? setAsking(i) : change({ done: i.key }, `${i.label.split(':')[0]}: done`))
  const known = i => { const w = howKnown(p, i.key, rules, { who: d.leaders?.find(l => l.id === d.me)?.name }); return w && i.at && !/^From Eterna/.test(w) ? `${w}, ${shortDate(i.at)}` : w } // P1301: how we know, and when
  const tel = String(row?.phone || '').replace(/[^\d+]/g, '')
  const foot = !p || who.guess || (result && asks?.of(p.id).some(q => q.topic === 'exam')) ? null : result ? <>
    <span className="t23-ask">{p.own ? 'Know how it went?' : `Did ${first} pass?`}</span>
    <button type="button" className="tp-primary fx-accent" disabled={busy} onClick={() => change({ result: 'passed' }, `${first} passed`)}>Passed</button>
    <button type="button" className="tp-btn ov-ghost" disabled={busy} onClick={() => change({ result: 'failed' }, `${first} is back at Studying`)}>Failed</button>
    <button type="button" className="tp-btn ov-ghost" disabled={busy} onClick={() => change({ result: 'no_show' }, `${first} is back at Studying`)}>Didn’t show</button>
  </> : to && !portal && !onWay ? <button type="button" className={left ? 'tp-btn ov-ghost' : 'tp-primary fx-accent'} disabled={busy} onClick={() => change({ step: to }, `${first} moved to ${stepWord(to)}`)} data-move={to}>Move to {stepWord(to)}<ArrowRight size={15} aria-hidden="true" /></button> : null
  const sub = [leader ? leaderWord(a || { leader: true }, house) : portal && !lic ? 'Getting licensed' : p ? `${stepWord(p.step)}${p.step_at ? ` · day ${Math.max(0, daysSince(p.step_at))}` : ''}` : null, from,
    a ? `last active ${a.last_active ? ago(a.last_active).toLowerCase() : 'not yet'}` : numbers.length ? 'WhatsApp, no portal account' : null].filter(Boolean).join(' · ')
  const part = (name, draw) => <Part key={name} name={name} of={who.row || who.id}>{draw}</Part> // one that fails says so in its own place
  const money = part('sales', () => (a || numbers.length > 0 || p?.sales || p?.stats || p?.step === 'selling') && <Numbers who={who} d={d} rules={rules} />)
  const saving = part('policies that need saving', () => (extra?.keeps ? extra.keeps(who, row && <PersonSaving person={row.id} />) : row && <PersonSaving person={row.id} />))
  const calls = part('calls', () => row?.calls && <EternaCalls c={row.calls} goal={rules.close_goal} at={d?.imports?.agent360?.door ? d.imports.agent360.at : null} />)
  const course = part('course', () => p && p.course && p.step === 'studying' && <CourseSection key={`c${p.id}`} p={p} rules={rules} />)
  const needs = part('what they need next', () => p && !portal && !onWay && <section className="t23-sec" aria-labelledby="t23-needs">
    {p.said === 'passed' && !p.own && <p className="c34-line" data-said-passed><Chip tone="green">Says they passed</Chip> {first} told us on their own page. The license number confirms it.</p>}
    <h3 id="t23-needs">{left ? `What ${first} needs next` : p.step === 'selling' ? `${first} has everything` : `Nothing left in ${stepWord(p.step)}`}</h3>
    {left > 0 && <ul className="t23-needs">{list.now.map(j => (STATE_LINK[j.key] && api?.path && d?.paths ? { ...j, ...stateLink(p, j) } : j)).map(i => (
      <li key={i.key} data-need={i.key}>
        <span className="tp-grow"><b>{i.label}</b>{i.hint && <small>{i.hint}</small>}{whyOpen(p, i.key, rules, false) && <small data-open-again>{whyOpen(p, i.key, rules, false)}</small>}
          {i.link && <a href={i.link} target="_blank" rel="noopener noreferrer">{i.linkWord}<ExternalLink size={11} aria-hidden="true" /></a>}</span>
        {(!i.auto || i.tick) && asking?.key !== i.key && !asked.includes(i.key) && !(result && ['exam_passed', 'exam_booked'].includes(i.key)) && <button type="button" className="fx-pillbtn" disabled={busy} onClick={() => tick(i)} aria-label={`${i.label}: done`}><Check size={14} aria-hidden="true" />{{ exam_booked: 'Booked', exam_passed: 'Passed' }[i.key] || 'Done'}</button>}
        {asking?.key === i.key && <DateAsk item={i} busy={busy} onCancel={() => setAsking(null)} onSave={async date => { if (await change({ done: i.key, date }, 'Saved')) setAsking(null) }} />}
      </li>
    ))}</ul>}
    {p.step === 'studying' && !failedExam(p) && <Studying p={p} busy={busy} change={change} />}
    {(list.later.length > 0 || list.done.length > 0) && <div className="t23-folds">
      {list.later.length > 0 && <Fold label={`Later (${list.later.length})`} open={more === 'later'} onToggle={() => setMore(more === 'later' ? null : 'later')} />}
      {list.done.length > 0 && <Fold label={`Done (${list.done.length})`} open={more === 'done'} onToggle={() => setMore(more === 'done' ? null : 'done')} />}
    </div>}
    {more === 'later' && <ul className="t23-small">{list.later.map(i => <li key={i.key}><span className="tp-grow">{i.label}</span><small>{stepWord(i.step)}</small></li>)}</ul>}
    {more === 'done' && <ul className="t23-small">{list.done.map(i => <li key={i.key}><Check size={13} aria-hidden="true" /><span className="tp-grow">{i.label}</span>
      <small data-known={i.key}>{known(i)}</small>
      {i.at && !i.auto && <button type="button" className="t23-undo" disabled={busy} onClick={() => change({ undo: i.key }, 'Put back on the list')} aria-label={`Undo ${i.label}`}><RotateCcw size={12} aria-hidden="true" /></button>}</li>)}</ul>}
  </section>)
  const their = part('their own page', () => (portal || (p?.agent_now && !!api?.portal)) && <TheirPortal key={`p${p.id}`} p={p} rules={rules} me={d.leaders?.find(l => l.id === d.me)?.name} api={api.portal} run={run} busy={busy} change={change} />)
  const way = part('their way to the first sale', () => onWay && <TheirWay key={`w${p.id}`} p={p} rules={rules} me={d.leaders?.find(l => l.id === d.me)?.name} api={api.portal} run={run} busy={busy} change={change} />)
  const told = part('what they told us', () => p && !p.out && api?.portal?.licensed && d?.paths && p.licensed && (a || portal) && <SaidLicensed key={`x${p.id}`} p={p} first={first} portal={portal} api={api.portal} busy={busy} run={run} />)
  const forms = part('forms', () => p?.forms && !p.out && !p.agent_now && api?.forms && <PersonForms key={`f${p.id}`} p={p} rules={rules} forms={d.forms} api={api} real={real} reload={reload} change={change} />)
  const path = part('steps', () => p && !portal && !onWay && <section className="t23-sec" aria-label="Steps">
    <ol className="t23-path">{pathOf(p).map(s => <li key={s.key} className={`is-${s.state}`} aria-current={s.state === 'now' ? 'step' : undefined}><i aria-hidden="true" /><span>{s.label}</span></li>)}</ol>
    <p className="t23-pathword">Step {stepIndex(p.step) + 1} of {STEPS.length}{to ? ` · next is ${stepWord(to)}` : ''}</p>
  </section>)
  const cars = part('carriers', () => (row?.carriers?.length > 0 || row?.eterna) && <Carriers p={row} rules={rules} />)
  const pay = part('pay', () => (row || a) && <SeePay key={`pay${who.id}`} ids={[row?.id, a?.agent_id].filter(Boolean)} name={who.name} real={real}>{(a && extra?.pay?.(who)) || null}</SeePay>) // P1286: not for another leader, the server says so
  const eterna = part('Eterna', () => row && d?.eterna && api?.eterna && <InEterna key={`e${row.id}`} row={row} e={d.eterna} api={api} busy={busy} onUndo={() => act.quiet(who)} />) // P1289

  return (
    <Drawer open={!!who} onClose={onClose} title={who.name} sub={sub} footer={foot}>
      <div className="t23-p t44-p" data-tracker-person={row?.id || ''} data-agent-drawer={a?.agent_id || ''} data-who={who.id}>
        {part('what they wait for', () => p && <PersonTurns t={turns} id={p.id} p={p} />)}
        {part('questions', () => p && asks && !who.guess && <PersonAsks t={asks} id={p.id} name={first} />)}
        {who.same.map(q => <SamePerson key={q.id} first={first} q={q} busy={busy} onAnswer={same => act.same(who, q, same)} />)}
        {p && who.guess && <CheckStep p={p} first={first} busy={busy} change={change} />}
        {!portal && a && (!p?.agent_now || p.way === 'new') && saidWord(p) && told}
        {who.needsName && <WaName r={numbers[0]} act={act} busy={busy} need />}
        {p && !who.guess && <div className={`t23-now is-${p.status}`}><Chip tone={STATUS[p.status].tone}>{STATUS[p.status].word}</Chip><b>{p.reason}</b></div>}
        {part('how we know', () => p && p.own && !who.guess && api?.own && <PersonOwn key={`o${p.id}`} p={p} api={api} busy={busy} run={run} eterna={rules.eterna !== false} />)}
        {leader && <p className="t87-role" data-role={isOwnerRow(a) ? 'owner' : 'leader'}><Chip tone="blue">{leaderWord(a || { leader: true }, house)}</Chip> {isOwnerRow(a) ? (house ? 'Runs the team.' : 'Owns the agency.') : 'Can invite, see stats, remove people and make Team Leaders.'}</p>}
        {part('right now', () => a && <Live a={a} listen={listen} real={real} />)}
        {tel && <div className="t23-reach">
          <a className="tp-btn ov-ghost" href={`tel:${tel}`}><Phone size={15} aria-hidden="true" />Call</a>
          <a className="tp-btn ov-ghost" href={`sms:${tel}`}><MessageSquare size={15} aria-hidden="true" />Text</a>
        </div>}
        {mate ? [saving, money, pay, eterna, calls, cars, their, forms] : portal ? [forms, their, course, ready ? null : part('what’s in the way', () => p.step === 'studying' && !failedExam(p) && <Studying key={`s${p.id}`} p={p} busy={busy} change={change} />), cars, money, pay, calls, eterna, saving] : onWay ? [way, cars, saving, money, pay, eterna, calls] : lic ? [saving, money, pay, eterna, calls, needs, cars, path] : [course, needs, path, cars, money, pay, calls, eterna, saving]}

        {portal && told}
        {part('who’s handling them', () => p && <section className="t23-sec" aria-labelledby="t23-hand"><h3 id="t23-hand">Who’s handling {first}</h3>
          <Select label={`Who’s handling ${p.name}`} value={p.handler || ''} disabled={busy}
            onChange={id => { if (id !== (p.handler || '')) { const l = d.leaders.find(x => x.id === id); change({ handler: id || null, handler_name: l?.name || null }, l ? `${firstOf(l.name)} is handling ${first}` : `Nobody handling ${first}`) } }}
            options={[{ value: '', label: 'Nobody yet' }, ...(d.leaders || []).map(l => ({ value: l.id, label: l.id === d.me ? `${l.name} (you)` : l.name }))]} />
          <Select label={`Next check on ${p.name}`} value={p.check_at || ''} disabled={busy} search={false} onChange={v => v !== (p.check_at || '') && change({ check_at: v || null }, v ? `Check on ${first} ${dayDate(v)}` : 'No check date')}
            options={[{ value: '', label: 'No check date' }, ...(p.check_at && !CHECK_DAYS.some(x => x.value === p.check_at) ? [{ value: p.check_at, label: `Check ${dayDate(p.check_at)}` }] : []), ...CHECK_DAYS]} />
          {!who.guess && <p className="t23-conf">{p.confirmed_at ? `Last confirmed by ${firstOf(p.confirmed_by)}, ${ago(p.confirmed_at).toLowerCase()}` : 'Nobody has confirmed this yet'}
            <button type="button" className="fx-pillbtn" disabled={busy} onClick={() => change({ confirm: true }, 'Confirmed')}>Still true</button></p>}</section>)}

        {part('notes', () => row && <Notes key={`n${row.id}`} p={row} busy={busy} change={change} />)}
        {part('Team WhatsApp', () => numbers.length > 0 && !who.needsName && <WaPart who={who} act={act} busy={busy} />)}
        {!portal && p?.agent_now && p.way !== 'new' && !!api?.portal && their}
        {extra?.account && a && part('their Ohvara account', () => extra.account(who))}
        {extra && leads(a) && act.lead ? <section className="t23-sec" aria-labelledby="t85-on"><h3 id="t85-on">On the team</h3><Role a={a} first={first} busy={busy} act={act} /></section> : <Role a={a} first={first} busy={busy} act={act} />}
        {p && (!a || portal) && <LeftTeam key={p.id} portal={portal} first={first} busy={busy} onLeft={async () => { if (await change({ out: 'left' }, `${first} is off the list`)) onClose() }} />}
      </div>
    </Drawer>
  )
}

// ── A step nobody has confirmed, and somebody who looks like two people ────────────────────────────────────────────
function CheckStep({ p, first, busy, change }) {
  const [pick, setPick] = useState(false)
  return (
    <div className="t44-card" data-check-step>
      <p><b>Is {first} at {stepWord(p.step)}?</b><small>{p.npn ? 'Their license is on file, so we started them here.' : p.licensed?.said ? 'They said they’re licensed when they joined.' : p.step === 'contracting' ? 'We guessed this when they joined.' : 'Nothing says they’re licensed yet, so we started them here.'}</small></p>
      {pick ? <Select label={`Where is ${p.name} now?`} value={p.step} search={false} disabled={busy} onChange={step => (step === p.step ? change({ confirm: true }, 'Confirmed') : change({ step }, `${first} moved to ${stepWord(step)}`))} options={STEPS.map(([value, label]) => ({ value, label }))} />
        : <div className="t44-two"><button type="button" className="tp-primary fx-accent" disabled={busy} onClick={() => change({ confirm: true }, 'Confirmed')} data-step-right>That’s right</button>
          <button type="button" className="tp-btn ov-ghost" onClick={() => setPick(true)} data-step-pick>Pick their step</button></div>}
    </div>
  )
}
// ── P1278: what they told us when they joined, and the leader's fix when they picked the wrong one ─────────────────
// In a recruit's portal it's "I already have my license", both ways, until there's a license number. An agent who said they're licensed and isn't goes to
// the recruit portal; the server refuses once they have leads, sales or a plan. wait = they made an account and this row is more than they typed, so it
// opens once their email is shown to be theirs.
function SaidLicensed({ p, first, portal, api, busy, run }) {
  const [sure, setSure] = useState(false), has = p.path === 'licensed', said = saidWord(p)
  if (portal && p.licensed.wait) return <div className="t44-card" data-said-licensed="wait"><p><b>{said || 'Getting licensed'}</b><small>{first} made an account{p.licensed.email ? ` with ${p.licensed.email}` : ''} and hasn’t confirmed that email yet. Their portal opens when they do.</small></p></div>
  if (portal && (!p.path_link || p.npn || (!has && stepIndex(p.step) >= stepIndex('npn')))) return null
  const w = !portal ? { t: said, s: `When they joined${p.licensed.at ? `, ${dayDate(p.licensed.at)}` : ''}. If that’s wrong, move ${first} to the recruit portal.`, fix: 'Not licensed yet', q: `Make ${first} a recruit?`, a: `${first} is signed out, and the next sign-in opens the recruit portal.${p.licensed.email ? ` They sign in with ${p.licensed.email}.` : ''}`, yes: 'Make a recruit', done: `${first} is a recruit now`, go: () => api.agent(p.id, false) }
    : has ? { t: said || 'Already has a license', s: 'So no course and no test. Contracts are next.', fix: 'Not licensed yet', q: `${first} isn’t licensed yet, right?`, a: 'The course and the state test come back.', yes: 'Right, not yet', done: `${first}’s course is back`, go: () => api.licensed(p.id, false) }
      : { t: said || 'Getting licensed', s: `If ${first} already has a license, the course and the test go away.`, fix: 'Already licensed', q: `${first} is licensed, right?`, a: 'The course and the test go away, and contracts are next.', yes: 'Yes, licensed', done: `${first} goes straight to contracts`, go: () => api.licensed(p.id, true) }
  return (
    <div className="t44-card" data-said-licensed={!portal ? 'agent' : has ? 'yes' : 'no'}>
      <p><b>{sure ? w.q : w.t}</b><small>{sure ? w.a : w.s}</small></p>
      <div className="t44-two">{sure
        ? <><button type="button" className="tp-primary fx-accent" disabled={busy} onClick={async () => { if (await run(w.go, w.done)) setSure(false) }} data-said-yes>{w.yes}</button><button type="button" className="tp-btn ov-ghost" onClick={() => setSure(false)}>Go back</button></>
        : <button type="button" className="tp-btn ov-ghost" disabled={busy} onClick={() => setSure(true)} data-said-fix>{w.fix}</button>}</div>
    </div>
  )
}
// P1278: anyone can type somebody's name and cell when they make an account, so both emails are here to tell two people apart. waits = the leader said yes, and
// it's done once that email is confirmed. An email nobody confirmed never keeps the portal when the other one is.
const mailWord = (who, m) => (m?.email ? ` ${who} ${m.email}${m.open ? ', not confirmed yet' : ''}.` : '')
function SamePerson({ first, q, busy, onAnswer }) {
  const [sure, setSure] = useState(false), { here, there } = q, open = here?.open !== there?.open && (here.open ? here : there)
  if (q.waits) return (
    <div className="t44-card" data-same={q.id} data-same-waits>
      <p><b>Same person as {q.name}</b><small>They’re one row once {first} opens the link we sent to {q.waits}.</small></p>
      <div className="t44-two"><button type="button" className="tp-primary fx-accent" disabled={busy} onClick={() => onAnswer('again')} data-same-again>Send it again</button><button type="button" className="tp-btn ov-ghost" disabled={busy} onClick={() => onAnswer(false)} data-same-no>Two people</button></div>
    </div>
  )
  // P1289: q is somebody who came in from Eterna. What Eterna has for them goes on this row, which stays.
  if (q.eterna) { const x = q.eterna, bits = [x.end && `license number ending ${x.end}`, x.email, x.n > 0 && `${x.n} ${x.n === 1 ? 'policy' : 'policies'}`].filter(Boolean); return (
    <div className="t44-card" data-same={q.id} data-same-eterna>
      <p><b>{sure ? 'Join them into one?' : `Is this ${q.name} in Eterna?`}</b><small>{sure ? `What Eterna has for ${q.name} goes on ${first}’s row. This can’t be split again.` : `${q.why}.${bits.length ? ` In Eterna: ${bits.join(', ')}.` : ''}`}</small></p>
      <div className="t44-two">{sure
        ? <><button type="button" className="tp-primary fx-accent" disabled={busy} onClick={() => onAnswer(true)} data-same-join>Join them</button><button type="button" className="tp-btn ov-ghost" onClick={() => setSure(false)}>Back</button></>
        : <><button type="button" className="tp-primary fx-accent" disabled={busy} onClick={() => setSure(true)} data-same-yes><Users size={15} aria-hidden="true" />Same person</button><button type="button" className="tp-btn ov-ghost" disabled={busy} onClick={() => onAnswer(false)} data-same-no>Two people</button></>}</div>
    </div>
  ) }
  const mails = here?.email !== there?.email ? `${mailWord('This one’s email is', here)}${mailWord('The other one’s is', there)}` : ''
  const portals = open && q.two ? ` They each have a portal. The sign-in with ${(open === here ? there : here).email || 'the other email'} stays, with the answers and files from both, because ${open.email} was never confirmed.`
    : open ? ` ${open.email} isn’t confirmed yet, so we may send a link there first.`
      : q.two ? ' They each have a portal: the one used last stays, with the answers and files from both.' : ''
  return (
    <div className="t44-card" data-same={q.id}>
      <p><b>{sure ? `Join them into one?` : `Same person as ${q.name}?`}</b><small>{sure ? `${first}’s deals and history move to ${q.name}.${portals} This can’t be split again.` : `${q.why}.${mails}`}</small></p>
      <div className="t44-two">{sure
        ? <><button type="button" className="tp-primary fx-accent" disabled={busy} onClick={() => onAnswer(true)} data-same-join>Join them</button><button type="button" className="tp-btn ov-ghost" onClick={() => setSure(false)}>Back</button></>
        : <><button type="button" className="tp-primary fx-accent" disabled={busy} onClick={() => setSure(true)} data-same-yes><Users size={15} aria-hidden="true" />Same person</button><button type="button" className="tp-btn ov-ghost" disabled={busy} onClick={() => onAnswer(false)} data-same-no>Two people</button></>}</div>
    </div>
  )
}

// ── Right now, and Listen while they're on a call ──────────────────────────────────────────────────────────────────
function useNow(on) {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => { if (!on) return undefined; const t = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(t) }, [on])
  return now
}
function Live({ a, listen, real }) {
  const now = useNow(!!a.call)
  const mine = a.call && listen?.on?.callId === a.call.id
  const l = liveOf(a.status)
  if (!a.call) return <p className={`t65-state is-${a.status}`}><span className={`t65-live is-${a.status}`} data-live={a.status}><Chip tone={l.tone}>{l.word}</Chip></span> {a.status === 'dialing' ? 'The Dialer is calling their leads. Listen shows here once someone picks up.' : a.status === 'available' ? 'In the portal, not on a call.' : 'Not in the portal right now.'}</p>
  return <>
    <div className={`t65-call${mine ? ' is-on' : ''}`} data-call={a.call.id}>
      <PhoneCall size={18} aria-hidden="true" />
      <span className="tp-grow"><b data-testid="t65-oncall">{onCallLine(a.call, now)}</b>
        <small>{mine ? 'You’re listening, muted. Only you hear it.' : a.call.kind === 'dialer' ? 'Dialer call' : 'Call on their team line'}</small></span>
      {a.call.can_listen && listen && (mine
        ? <button type="button" className="tp-btn ov-ghost" onClick={() => listen.stop()} data-listen-stop><Square size={14} aria-hidden="true" />Stop listening</button>
        : <button type="button" className="tp-primary fx-accent" disabled={listen.busy} onClick={() => listen.start(a)} data-listen><Ear size={16} aria-hidden="true" />Listen</button>)}
    </div>
    {a.call.can_listen && !mine && <p className="tp-sub t65-hint">Listen joins muted: the lead never hears you, and {firstOf(a.name)} sees that you’re listening.{real ? '' : ' Sample only: no call is placed.'}</p>}
  </>
}

// ── Sales and calls: one table, then the Dialer and Eterna's numbers ───────────────────────────────────────────────
function Numbers({ who, d, rules }) {
  const { agent: a, row: p, numbers } = who
  const n = v => <b className="tm-mono">{v ?? 0}</b>, m = v => <b className="tp-money">{ap(v)}</b>
  const loose = numbers.filter(w => !a || w.agent_id !== a.agent_id)
  const all = !!a || loose.length > 0 // the four windows; someone known only from their steps has week and month
  const of = (k, f) => (all ? (Number(a?.[k]?.[f === 'deals' ? 'sales' : f]) || 0) + loose.reduce((t, w) => t + (Number(w[k]?.[f]) || 0), 0) : p?.sales?.[k]?.[f] || 0)
  const cols = all ? [['today', 'Today'], ['week', 'Week'], ['month', 'Month'], ['all', 'All time']] : [['week', 'Week'], ['month', 'Month']]
  const x = a?.dialer_month
  const stats = p && (p.stats || p.step === 'selling')
  return (
    <section className="t23-sec" aria-labelledby="t23-sales"><h3 id="t23-sales">Sales{a ? ' and calls' : ''}</h3>
      <table className="tm-stats t59-dtable t44-nums" data-numbers>
        <thead><tr><th scope="col"><span className="ag-vh">Number</span></th>{cols.map(([k, w]) => <th key={k} scope="col">{w}</th>)}</tr></thead>
        <tbody>
          <tr><th scope="row">AP</th>{cols.map(([k]) => <td key={k}>{m(of(k, 'ap'))}</td>)}</tr>
          <tr><th scope="row">Sales</th>{cols.map(([k]) => <td key={k}>{n(of(k, 'deals'))}</td>)}</tr>
          {a && <tr><th scope="row">Appointments</th>{cols.map(([k]) => <td key={k}>{n(a[k]?.appointments)}</td>)}</tr>}
        </tbody>
      </table>
      {stats && !p.calls && <dl className="t23-kpis">
        <div className={closeRateLow(p, rules) ? 'is-low' : ''}><dt>Close rate</dt><dd className="tm-mono">{p.stats?.close != null ? `${p.stats.close}%` : '—'}</dd><small>{p.stats?.close == null ? 'No data yet' : p.stats.calls < rules.close_min_calls ? `Only ${p.stats.calls} calls so far` : `Goal ${rules.close_goal}%, ${p.stats.calls} calls`}</small></div>
        <div><dt>Still active at 3 months</dt><dd className="tm-mono">{p.stats?.m3 != null ? `${p.stats.m3}%` : '—'}</dd><small>{p.stats?.m3 != null ? 'Policies kept' : 'No data yet'}</small></div>
      </dl>}
      {stats && !p.calls && p.stats && d?.imports?.agent360?.at && <p className="t23-src">Close rate and 3 months: Eterna, {shortDate(d.imports.agent360.at)}</p>}
      {a && <dl className="t59-dl t44-calls" aria-label="Calls and Dialer">
        <div><dt>Calls today</dt><dd className="tm-mono">{a.calls_today ?? 0}</dd></div>
        <div><dt>Dialer this week</dt><dd className="tm-mono">{hrs(a.dialer_minutes_week)}</dd></div>
        <div><dt>Dials this month</dt><dd className="tm-mono">{x?.dials ?? 0}</dd></div>
        <div><dt>Connects</dt><dd className="tm-mono">{x?.connects ?? 0}</dd></div>
        <div><dt>Talk time</dt><dd className="tm-mono">{talkTime(x?.talk_secs)}</dd></div>
        <div><dt>Sold on the Dialer</dt><dd className="tm-mono">{x?.sold ?? 0}</dd></div>
      </dl>}
    </section>
  )
}

export function Carriers({ p, rules }) {
  const waiting = waitingCarriers(p, rules)
  const done = p.carriers.filter(c => carrierState(c, rules) === 'done')
  const turned = p.carriers.filter(c => c.status === 'Rejected')
  const slow = rules.eterna !== false && p.quiet !== true && waiting[0]?.days > rules.carrier_watch ? waiting[0] : null // P1301: a contract that doesn't move. (quiet: true = only in Eterna, not on the list)
  return (
    <section className="t23-sec" aria-labelledby="t23-car"><h3 id="t23-car">Carriers</h3>
      {p.eterna && <p className="t23-src" data-eterna-status>Eterna says {p.eterna.status}{p.eterna.at ? `, since ${shortDate(p.eterna.at)}` : ''}</p>}
      <ul className="t23-cars">
        {waiting.map(c => <li key={c.name}><span className="tp-grow">{c.name}<From c={c} /></span><small>{c.status}{c.days != null ? `, ${c.days} ${c.days === 1 ? 'day' : 'days'}` : ''}</small><Chip tone="warn">Waiting</Chip></li>)}
        {done.map(c => <li key={c.name}><span className="tp-grow">{c.name}<From c={c} /></span>{c.status !== 'Completed' && <small>{c.status}, counts</small>}<Chip tone="green">Done</Chip></li>)}
        {turned.map(c => <li key={c.name}><span className="tp-grow">{c.name}<From c={c} /></span><Chip tone="rose">Rejected</Chip></li>)}
      </ul>
      {slow && <p className="t23-src" data-contract-call>{slow.name} hasn’t moved for {slow.days} days. {CONTRACT_CALL}</p>}</section>
  )
}

function Notes({ p, busy, change }) {
  const [note, setNote] = useState('')
  return (
    <section className="t23-sec" aria-labelledby="t23-notes"><h3 id="t23-notes">Notes</h3>
      <form className="t23-note" onSubmit={async e => { e.preventDefault(); if (note.trim() && await change({ note: note.trim() }, 'Note saved')) setNote('') }}>
        <StickyNote size={14} aria-hidden="true" /><input className="tp-input" placeholder="Add a note" aria-label={`Add a note about ${p.name}`} maxLength={1000} value={note} onChange={e => setNote(e.target.value)} />
        <button type="submit" className="fx-pillbtn" disabled={!note.trim() || busy}>Save</button></form>
      {p.log?.length > 0 && <details className="t23-log"><summary><History size={12} aria-hidden="true" />History ({p.log.length})</summary>
        <ol>{p.log.map((g, i) => <li key={i}><span className="tp-grow">{g.text}</span><small>{firstOf(g.by)}, {ago(g.at).toLowerCase()}</small></li>)}</ol></details>}
    </section>
  )
}

// ── Team WhatsApp: the name their deals show under, linking a number to an account, the last deal ──────────────────
const NAME_LINK = 'https://saintimperialgroup.com/name'
function WaName({ r, act, busy, need = false }) {
  const [edit, setEdit] = useState(need ? '' : null)
  if (edit == null) return <button type="button" className="t23-fold" onClick={() => setEdit(r.real_name || '')} data-wa-name><Pencil size={14} aria-hidden="true" />{r.real_name ? 'Edit name' : 'Add name'}</button>
  const form = (
    <form className="t30-name" onSubmit={async e => { e.preventDefault(); if (await act.waName(r.sender_key, edit) && !need) setEdit(null) }}>
      <input className="tp-input t88-name-in" aria-label={`Real name for ${r.wa_name || 'this number'}`} placeholder="First and last name" value={edit} maxLength={60} onChange={e => setEdit(e.target.value)} />
      <button type="submit" className="tp-primary fx-accent" disabled={busy || edit.trim().length < 2}><Check size={15} aria-hidden="true" />Save</button>
      {!need && <button type="button" className="tp-btn ov-ghost" onClick={() => setEdit(null)}>Cancel</button>}
    </form>
  )
  return need ? <div className="t44-card" data-need-name><p><b>Who is this?</b><small>Add their name, or send them <a href={NAME_LINK} target="_blank" rel="noopener noreferrer">saintimperialgroup.com/name</a>. It re-labels their past deals, here and on Discord.</small></p>{form}</div> : form
}
function WaPart({ who, act, busy }) {
  return (
    <section className="t23-sec" aria-labelledby="t44-wa"><h3 id="t44-wa">Team WhatsApp</h3>
      {who.numbers.map(r => (
        <div key={r.sender_key} className="t44-wa" data-wa-numbers={r.sender_key}>
          <p className="tp-sub">{r.last_deal ? `Last deal ${winWhen(r.last_deal)}. ` : 'No deals posted yet. '}{r.wa_name && r.wa_name !== who.name ? `WhatsApp name: ${r.wa_name}. ` : ''}<span className="tm-mono">{waNumber(r)}</span></p>
          <p className="tp-sub">From WhatsApp: <span className="tp-money">{ap(r.month?.ap)}</span> on {r.month?.deals || 0} this month, <span className="tp-money">{ap(r.all?.ap)}</span> on {r.all?.deals || 0} all time.</p>
          <div className="t30-acts">
            {!r.agent_id && <WaName r={r} act={act} busy={busy} />}
            {!r.agent_id && r.match && <button type="button" className="t23-fold" disabled={busy} onClick={() => act.waLink(r.sender_key, r.match.agent_id, `${r.name}’s WhatsApp deals now count for ${r.match.name}`)} data-wa-link><Link2 size={14} aria-hidden="true" />Link to {r.match.name}’s account</button>}
          </div>
        </div>
      ))}
      <p className="tp-sub">Their deals count by themselves from each post. AP is approved deals, Central time, same as Discord.</p>
    </section>
  )
}

const leads = a => { const can = leaderActions(a); return !!a && (can.make || can.unmake || can.remove) }
function Role({ a, first, busy, act }) {
  const can = leaderActions(a)
  if (!leads(a) || !act.lead) return a ? <p className="tp-sub">Their leads, clients, billing and settings stay theirs.</p> : null
  return <>
    <div className="t87-acts" data-leader-acts>
      {can.make && <button type="button" className="tp-btn ov-ghost" disabled={busy} onClick={() => act.lead(a, true)} data-make-leader><ShieldCheck size={15} aria-hidden="true" />Make Team Leader</button>}
      {can.unmake && <button type="button" className="tp-btn ov-ghost" disabled={busy} onClick={() => act.lead(a, false)} data-unmake-leader><ShieldOff size={15} aria-hidden="true" />Remove as leader</button>}
      {can.remove && <button type="button" className="tp-btn ov-ghost" disabled={busy} onClick={() => act.remove(a)} data-remove><UserMinus size={15} aria-hidden="true" />Remove from team</button>}
    </div>
    <p className="tp-sub">{first}’s leads, clients, billing and settings stay theirs.</p>
  </>
}

const Fold = ({ label, open, onToggle }) => <button type="button" className="t23-fold" aria-expanded={open} onClick={onToggle}>{label}<ChevronDown size={14} aria-hidden="true" /></button>

function DateAsk({ item, busy, onSave, onCancel }) {
  const ahead = !!item.ahead
  const days = useMemo(() => dayList(ahead), [ahead])
  const [day, setDay] = useState(ahead ? '' : days[0].value)
  const [time, setTime] = useState('')
  return (
    <div className="t23-date">
      <Select label={`${item.label}, day`} placeholder="Pick a day" value={day} options={days} search={false} onChange={setDay} />
      {item.time && <Select label={`${item.label}, time`} placeholder="Time" value={time} options={timeOptions(7, 20)} search={false} onChange={setTime} />}
      <button type="button" className="tp-primary fx-accent" disabled={!day || (item.time && !time) || busy} onClick={() => onSave(item.time ? `${day}T${time}` : day)}>Save</button>
      <button type="button" className="fx-x" aria-label="Cancel" onClick={onCancel}><X size={16} aria-hidden="true" /></button>
    </div>
  )
}

// What leaders check daily while someone studies: course % and exam booked. One documented blocker holds them at Watch.
function Studying({ p, busy, change }) {
  const [pct, setPct] = useState('')
  const [why, setWhy] = useState(null)
  return (
    <div className="t23-study">
      {!p.course && <form onSubmit={async e => { e.preventDefault(); const n = Number(pct); if (pct !== '' && n >= 0 && n <= 100 && await change({ course_pct: Math.round(n) }, 'Course saved')) setPct('') }}>
        <span className="tp-grow">Course <b className="tm-mono">{p.course_pct != null ? `${p.course_pct}%` : 'not set'}</b></span>
        <input className="tp-input" inputMode="numeric" placeholder="%" aria-label="Course percent" value={pct} onChange={e => setPct(e.target.value.replace(/\D/g, '').slice(0, 3))} />
        <button type="submit" className="fx-pillbtn" disabled={pct === '' || Number(pct) > 100 || busy}>Save</button>
      </form>}
      {p.blocker ? <p><span className="tp-grow">Blocker: {p.blocker.note}</span><button type="button" className="fx-pillbtn" disabled={busy} onClick={() => change({ blocker: null }, 'Blocker cleared')}>Clear</button></p>
        : why == null ? <button type="button" className="t23-fold" onClick={() => setWhy('')}>Log a real blocker</button>
          : <form onSubmit={async e => { e.preventDefault(); if (why.trim() && await change({ blocker: why.trim() }, 'Blocker saved')) setWhy(null) }}>
            <input className="tp-input tp-grow" autoFocus placeholder="No test dates, ID issue…" aria-label="What’s blocking the exam" maxLength={120} value={why} onChange={e => setWhy(e.target.value)} />
            <button type="submit" className="fx-pillbtn" disabled={!why.trim() || busy}>Save</button></form>}
    </div>
  )
}

function LeftTeam({ first, busy, onLeft, portal }) {
  const [sure, setSure] = useState(false)
  return sure ? <div className="t23-left"><span className="tp-grow">Take {first} off the list? Their history stays.</span>
    <button type="button" className="tp-btn ov-ghost" disabled={busy} onClick={onLeft} data-left>Yes, they left</button><button type="button" className="tp-btn ov-ghost" onClick={() => setSure(false)}>Keep</button></div>
    : <button type="button" className="t23-fold t23-leftbtn" onClick={() => setSure(true)}>{portal ? 'Not in anymore' : `${first} left the team`}</button>
}

