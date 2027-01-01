import { useId, useState } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { ChevronDown, ChevronLeft, ChevronRight, Target } from 'lucide-react'
import { Avatar, Chip, Drawer, Empty, Switch, useNote } from './kit'
import { LogoWait } from '../components/shared/Loader'
import { PageError } from '../components/shared/PageError'
import { paths } from './paths'
import { whenWord } from '../lib/door1237.js'
import { shortDate } from '../lib/tracker1223.js'
import { dollars, many, policies } from '../lib/saving1240.js'
import { counted, goalWord, inMonth, isNow, KEYS, leftOut, monthWord, NAMES, nextStep, NOTHING, pointWord, readAge, retentionView, stepMonth } from '../lib/retention1270.js'
import { useTeamSaving } from './useSaving1240'
import { useRetention, useRetentionOn } from './useRetention1270'
import { Line, TeamRow } from './Saving1240'
import { useAct } from './savingAct1240'
import './saving1240.css'
import './tracker1223.css'
import './tracker1230.css'
import './retention1270.css'

// P1270 (Brayden, Dec 25) — Retention: a leader opens it and sees who's keeping policies and who isn't. Every number and word is
// lib/retention1270.js, the same as Athena's. The policies behind a row are P1240's own rows and buttons, never a second list.
const FIRST = 20
const ap = x => `${dollars(x.ap)} AP`
const HEADS = ['Agent', 'About to fall off', 'Fell off', '30 days', '3 months', 'Charged back', 'Saved']

const HELD = ' A newer update is waiting for a check.'
function Next({ d }) {
  const x = nextStep(d)
  return x && <p className="r70-read r70-next" data-next>{x.say} {x.out ? <a href={x.out} target="_blank" rel="noopener noreferrer">{x.label}</a> : <Link to={x.to}>{x.label}</Link>}</p>
}
function Read({ d }) {
  const age = readAge(d)
  if (!age.at) return <p className="r70-read" data-read="never">{NOTHING}. The numbers show here once it’s read.{d.held && HELD}</p>
  return <p className={`r70-read${age.late ? ' is-late' : ''}`} data-read={age.late ? 'late' : 'ok'} role={age.late ? 'status' : undefined}>
    {age.late ? <><b>Eterna was last read {age.days > 1 ? `${many(age.days, 'day')} ago` : 'over a day ago'}</b>, {whenWord(age.at)}. These numbers may be behind.</> : `Eterna was last read ${whenWord(age.at)}.`}{d.held && HELD}</p>
}
const Tile = ({ k, label, big, small, low, money, unread }) => <div data-kpi={k} className={low ? 'is-low' : ''}><dt>{label}</dt><dd className="tm-mono">{unread ? '—' : big}</dd><small>{unread ? NOTHING : money ? <><span className="tp-money">{dollars(money.ap)}</span> AP</> : small}</small></div>
// One percent in a row: the number, and the goal under it only when it's missed.
const Pct = ({ k, p, goal }) => <span className={`r70-pct is-${p.kind}${p.ok === false ? ' is-bad' : ''}`} data-pct={k} title={p.kind === 'pct' ? `${NAMES[k]}: ${p.why}` : p.why}><b className={p.kind === 'few' ? '' : 'tm-mono'}>{p.text}</b>{p.ok === false && <small>{k === 'rcb' ? `Goal under ${goal}%` : `Goal ${goal}%`}</small>}</span>
const Count = ({ x, bad, d }) => (!counted(d) ? <span className="r70-zero" title={NOTHING}>—</span> : x.n ? <span className={bad ? 'is-bad' : ''}><b className="tm-mono">{x.n}</b><small className="tp-money">{dollars(x.ap)}</small></span> : <span className="r70-zero tm-mono">0</span>)

export default function Retention({ phone = false }) {
  const [month, setMonth] = useState(null), [who, setWho] = useState(null), [goals, setGoals] = useState(false), [full, setFull] = useState(false), [none, setNone] = useState(false)
  const r = useRetention({ month }), d = r.data
  if (!d) return <section className="fx-tile t59-sec" data-tab="retention">{r.error ? <PageError part onRetry={r.reload} /> : r.loading ? <LogoWait h={320} onRetry={r.reload} /> : <Empty title="Retention is off for this team" sub="Nothing else changes." />}</section>
  const v = retentionView(d), now = isNow(d), rows = full ? v.rows : v.rows.slice(0, FIRST), sel = v.rows.find(p => p.id === who) || null
  const bare = !counted(d) && !v.rows.length   // P1283: policies never read and nobody has a number: one line, never a list of zeros
  const turn = by => { const m = stepMonth(d.month, by); setMonth(m >= String(d.today).slice(0, 7) ? null : m) }
  return (
    <section className={`r70${phone ? ' is-phone' : ''}`} aria-label="Retention" data-tab="retention" data-month={d.month} aria-busy={r.turning}>
      <div className="fx-tile r70-top">
        <header className="r70-h"><div><h2>Retention</h2><p>Who’s keeping their policies, and who needs help.{v.rows.some(p => p.quiet) && ' It counts everybody in Eterna, also people who aren’t on your list yet.'}</p></div>
          <div className="r70-tools">
            {!bare && <div className="r70-month" role="group" aria-label="Month"><button type="button" onClick={() => turn(-1)} disabled={d.month <= d.from || r.turning} aria-label="Month before"><ChevronLeft size={18} aria-hidden="true" /></button><b aria-live="polite">{monthWord(d.month)}</b><button type="button" onClick={() => turn(1)} disabled={now || r.turning} aria-label="Next month"><ChevronRight size={18} aria-hidden="true" /></button></div>}
            <button type="button" className="tp-btn ov-ghost r70-goals" onClick={() => setGoals(true)} data-goals-open><Target size={15} aria-hidden="true" />Goals</button></div></header>
        {!bare && <dl className="t23-kpis r70-kpis">
          <Tile k="risk" label="About to fall off" big={v.risk.n} money={v.risk} low={v.risk.n > 0} unread={!counted(d)} />
          <Tile k="off" label={`Fell off ${inMonth(d)}`} big={v.off.n} money={v.off} unread={!counted(d)} />
          <Tile k="saved" label={`Saved ${inMonth(d)}`} big={v.saved.n} money={v.saved} unread={!counted(d)} />
          <Tile k="m3" label="Still active at 3 months" big={v.m3.kind === 'few' ? 'Too few' : v.m3.text} low={v.m3.ok === false} small={v.m3.kind === 'none' ? v.m3.why : v.m3.kind === 'few' ? `${policies(v.m3.n)} so far` : `${goalWord('m3', d.goals.m3)}${v.m3.n ? `, from ${policies(v.m3.n)}` : ''}`} />
        </dl>}
        <Read d={d} /><Next d={d} />
      </div>

      {!bare && <div className="fx-tile r70-card">
        <header className="r70-ch"><h3>By agent</h3><p>Who needs help first. Tap someone to see their policies.</p></header>
        {!v.rows.length ? <Empty title={readAge(d).at ? 'No policies yet' : NOTHING} sub={readAge(d).at ? 'Agents show here once Eterna has a policy for them.' : 'Agents show here after the first update.'} /> : <>
          {!phone && <div className="r70-r is-h" aria-hidden="true">{HEADS.map(h => <span key={h}>{h}</span>)}<i /></div>}
          <ul className="t30-rows r70-rows">{rows.map(p => <Row key={p.id} p={p} d={d} phone={phone} onOpen={() => setWho(p.id)} />)}</ul>
          {rows.length < v.rows.length && <button type="button" className="t30-all" onClick={() => setFull(true)}>Show all {v.rows.length} agents</button>}</>}
        {counted(d) && v.none.length > 0 && <div className="r70-none"><button type="button" className="t23-fold" aria-expanded={none} onClick={() => setNone(o => !o)} data-none={v.none.length}>{NOTHING} ({v.none.length})<ChevronDown size={14} aria-hidden="true" /></button>{none && <p>{v.none.map(p => p.name).join(', ')}</p>}</div>}
      </div>}

      <Carriers list={v.carriers} d={d} phone={phone} />

      {(v.wait.n > 0 || v.old.n > 0 || leftOut(d)) && <ul className="r70-notes" data-notes>
        {v.wait.n > 0 && <li>{policies(v.wait.n)} ({ap(v.wait)}) {v.wait.n === 1 ? 'is' : 'are'} still going through: pending, in underwriting or approved. {v.wait.n === 1 ? 'It isn’t' : 'They aren’t'} counted as about to fall off.</li>}
        {v.old.n > 0 && <li>{policies(v.old.n)} ({ap(v.old)}) had already fallen off the first time we read Eterna. It doesn’t say when, so {v.old.n === 1 ? 'it isn’t' : 'they aren’t'} in any month.</li>}
        {leftOut(d) && <li>{leftOut(d)}</li>}</ul>}

      <Person p={sel} d={d} onClose={() => setWho(null)} onMoved={r.reload} />
      <Goals key={goals ? 'open' : 'shut'} open={goals} d={d} api={r.api} onClose={() => setGoals(false)} onSaved={x => (month ? r.reload() : r.put(x))} />
    </section>
  )
}

function Row({ p, d, phone, onOpen }) {
  const say = `${p.name}${p.you ? ', you' : ''}. ${policies(p.risk.n)} about to fall off, ${dollars(p.risk.ap)} AP. ${p.off.n} fell off ${inMonth(d)}. ${KEYS.map(k => `${NAMES[k]}: ${p.pct[k].kind === 'none' ? p.pct[k].why : p.pct[k].text}${p.pct[k].ok === false ? ', misses the goal' : ''}`).join('. ')}. ${p.saved.n} saved.`
  const name = <span className="t30-p"><Avatar name={p.name} id={p.agent || p.id} /><span><b>{p.name}</b>{p.you ? <Chip tone="blue">You</Chip> : p.gone ? <Chip tone="mute">Left the team</Chip> : p.quiet ? <Chip tone="mute">From Eterna</Chip> : null}</span></span>
  return (
    <li><button type="button" className="r70-r" onClick={onOpen} data-person={p.id} data-risk={p.risk.n} aria-label={say}>
      {name}
      {phone ? <>
        <span className={`r70-lead${p.risk.n ? ' is-bad' : ''}`}><b className="tm-mono">{counted(d) ? p.risk.n : '—'}</b><small>about to fall off{p.risk.n > 0 && <>, <span className="tp-money">{dollars(p.risk.ap)}</span></>}</small></span>
        <span className="r70-small">{counted(d) && <><span><b className="tm-mono">{p.off.n}</b> fell off</span><span><b className="tm-mono">{p.saved.n}</b> saved</span></>}
          {KEYS.map(k => <span key={k} className={p.pct[k].ok === false ? 'is-bad' : ''} data-pct={k}>{{ d30: '30 days', m3: '3 months', rcb: 'Charged back' }[k]} <b className={p.pct[k].kind === 'few' ? '' : 'tm-mono'}>{p.pct[k].text}</b></span>)}</span>
      </> : <><Count x={p.risk} d={d} bad /><Count x={p.off} d={d} />{KEYS.map(k => <Pct key={k} k={k} p={p.pct[k]} goal={d.goals[k]} />)}<Count x={p.saved} d={d} /></>}
      <ChevronRight size={18} aria-hidden="true" />
    </button></li>
  )
}

function Carriers({ list, d, phone }) {
  const off = list.filter(c => c.n), risk = list.reduce((t, c) => t + c.risk, 0)
  if (!list.length) return null
  const unsure = off.some(c => c.unsure)
  return (
    <div className="fx-tile r70-card" data-carriers={list.length}>
      <header className="r70-ch"><h3>By carrier</h3><p>{off.length ? `Where policies fell off ${inMonth(d)}: before the first payment, or after it.` : `Nothing fell off ${inMonth(d)}.`}</p></header>
      <div className="r70-scroll"><table className="r70-t"><thead><tr><th scope="col">Carrier</th><th scope="col">Fell off</th><th scope="col">{phone ? 'Before' : 'Before first payment'}</th><th scope="col">{phone ? 'After' : 'After first payment'}</th>{unsure && <th scope="col">Not sure</th>}{risk > 0 && <th scope="col">{phone ? 'At risk' : 'About to fall off'}</th>}</tr></thead>
        <tbody>{list.map(c => <tr key={c.carrier} data-carrier={c.carrier}><th scope="row">{c.carrier}</th><td><b className="tm-mono">{c.n}</b>{c.n > 0 && <small className="tp-money">{dollars(c.ap)}</small>}</td><td className="tm-mono">{c.before}</td><td className="tm-mono">{c.after}</td>{unsure && <td className="tm-mono">{c.unsure}</td>}{risk > 0 && <td className="tm-mono">{c.risk}</td>}</tr>)}</tbody></table></div>
      {phone && <p className="t23-src">Before and after are the first payment.</p>}
      {unsure && <p className="t23-src">Not sure: Eterna never showed whether it was paid.</p>}
    </div>
  )
}

// One agent's policies. Where P1240's list has it, its row and its buttons; the rest is a line to read.
function Person({ p, d, onClose, onMoved }) {
  const loc = useLocation(), q = new URLSearchParams(loc.search)
  if (!p) return <Drawer open={false} onClose={onClose} title="" />
  return (
    <Drawer open onClose={onClose} title={p.name} sub={p.risk.n ? `${policies(p.risk.n)} about to fall off, ${ap(p.risk)}` : counted(d) ? 'Nothing about to fall off' : 'No policies from Eterna yet'}>
      <div className="t23-p r70-person" data-retention-person={p.id}>
        {/* P1289: they came in from Eterna, so their policies are here to read and ring nobody */}
        {p.quiet && (q.set('tab', /^\/(preview\/)?admin/.test(loc.pathname) ? 'tracker' : 'agents'), q.set('person', p.id), <p className="r70-read" data-quiet>They came in from Eterna, so nobody gets told about these. <Link to={`${loc.pathname}?${q}`}>Put them on the list, on Agents</Link></p>)}
        <Policies p={p} d={d} onMoved={onMoved} /></div>
    </Drawer>
  )
}
// P1285: the same, on their own page (Brayden's Our team). saving = what that page shows when there's no Retention for them.
export function PersonKeeps({ who, saving }) {
  const on = useRetentionOn().data === 'team', r = useRetention({ on }), d = r.data, v = d && retentionView(d)
  const p = v?.rows.find(x => (who.row && x.id === who.row.id) || (who.agent && x.agent === who.agent.agent_id))
  if (!on || !v || (!p && who.view !== 'lic')) return saving || null
  return (
    <section className="t23-sec r70-person" aria-labelledby="r70-keeps" data-person-keeps={p ? p.id : ''}><h3 id="r70-keeps">Keeping their policies</h3>
      {p ? <Policies p={p} d={d} onMoved={r.reload} deep /> : <><p className="r70-read">{NOTHING} about their policies.</p>{saving}</>}</section>
  )
}
function Policies({ p, d, onMoved, deep = false }) {
  const s = useTeamSaving(), [busy, act] = useAct(s.put, s.reload), [on, setOn] = useState(null), h = useId(), H = deep ? 'h4' : 'h3'
  const go = async (f, said) => { const ok = await act(f, said); if (ok) onMoved(); return ok }
  const live = new Map((s.data?.items || []).filter(x => x.person === p.id).map(x => [x.id, x])), shown = new Set([...p.risk.list, ...p.off.list].map(x => x.id)), rest = [...live.values()].filter(x => !shown.has(x.id))
  const item = x => (live.has(x.id) ? <TeamRow key={x.id} x={live.get(x.id)} open={on === x.id} onOpen={() => setOn(o => (o === x.id ? null : x.id))} busy={busy} go={go} api={s.api} extra={x.state === 'off' ? pointWord(x) : null} />
    : <li key={x.id} data-retention-item={x.id}><Line x={x} todo={x.closed === 'gone' ? 'Marked gone for good.' : x.closed === 'stop' ? 'They asked not to be called.' : null} sub={[x.state === 'off' && pointWord(x), x.gone && `Eterna stopped showing it ${shortDate(x.gone)}`].filter(Boolean).join(' · ')} /></li>)
  const group = (k, title, list, sum) => list.length > 0 && <section className="t23-sec" aria-labelledby={`${h}${k}`} data-retention-group={k}><H id={`${h}${k}`}>{title} ({list.length})</H>{sum && <p className="t23-src">{ap(sum)}</p>}<ul className="s40-list">{list}</ul></section>
  const good = `Nothing fell off ${inMonth(d)} and nothing needs saving.`
  return <>
    <dl className="t23-kpis r70-three">{KEYS.map(k => { const x = p.pct[k]; return <Tile key={k} k={k} label={NAMES[k]} big={x.text} low={x.ok === false} small={x.kind === 'pct' ? goalWord(k, d.goals[k]) : x.why} /> })}</dl>
    {group('risk', 'About to fall off', p.risk.list.map(item), p.risk)}
    {group('off', `Fell off ${inMonth(d)}`, p.off.list.map(item), p.off)}
    {group('rest', 'Also on the saving list', rest.map(item))}
    {counted(d) && !shown.size && !rest.length && (deep ? <p className="r70-read">{good}</p> : <Empty title="All good here" sub={good} />)}
    {p.saved.n > 0 && <p><Chip tone="green">{`${p.saved.n} saved ${inMonth(d)}, ${ap(p.saved)}`}</Chip></p>}
  </>
}

const ASK = { d30: ['30-day persistency', 'Policies still active after 30 days, at least'], m3: ['3-month persistency', 'Policies still active after 3 months, at least'], rcb: ['Rapid chargebacks', 'Policies charged back early, under'] }
const START = { d30: 90, m3: 80, rcb: 10 }
function Goals({ open, d, api, onClose, onSaved }) {
  const note = useNote(), [busy, setBusy] = useState(false)
  const [g, setG] = useState(() => Object.fromEntries(KEYS.map(k => [k, { on: d.goals[k] != null, v: String(d.goals[k] ?? START[k]) }])))
  const val = k => (g[k].on ? Number(g[k].v) : null), bad = KEYS.some(k => g[k].on && !(Number.isInteger(val(k)) && val(k) >= 1 && val(k) <= 100)), same = KEYS.every(k => val(k) === (d.goals[k] ?? null))
  const set = (k, x) => setG(o => ({ ...o, [k]: { ...o[k], ...x } }))
  const save = async e => { e.preventDefault(); setBusy(true); try { onSaved(await api.goals({ d30: val('d30'), m3: val('m3'), rcb: val('rcb') })); note('Goals saved'); onClose() } catch (x) { note.bad(x.message) } finally { setBusy(false) } }
  return (
    <Drawer open={open} onClose={onClose} title="Goals" sub="For your whole team. Anyone who misses one is marked.">
      <form className="t23-p r70-gform" onSubmit={save} data-goals>
        {KEYS.map(k => <div key={k} className="r70-goal" data-goal={k}><span><b>{ASK[k][0]}</b><small>{ASK[k][1]}</small></span>
          <span className="r70-gv"><input className="tp-input tm-mono" inputMode="numeric" maxLength={3} disabled={!g[k].on} value={g[k].v} onChange={e => set(k, { v: e.target.value.replace(/\D/g, '') })} aria-label={`${ASK[k][0]} goal, percent`} /><i aria-hidden="true">%</i></span>
          <Switch on={g[k].on} onChange={on => set(k, { on })} label={`${ASK[k][0]} goal`} /></div>)}
        {bad && <p className="t23-src" role="alert">A goal is a number from 1 to 100.</p>}
        <button type="submit" className="tp-primary fx-accent" disabled={busy || bad || same}>Save</button>
      </form>
    </Drawer>
  )
}

// An agent's own, on their Team page. Nobody else's numbers are in it.
export function MyRetention() {
  const on = useRetentionOn().data === 'own', { data: d } = useRetention({ mine: true, on })
  const p = d ? retentionView(d).rows[0] : null
  if (!on || !d || (!p && !readAge(d).at)) return null
  if (!p) return <section className="fx-tile t59-sec r70-mine" data-retention="mine"><h2>Your policies</h2><p className="r70-read">{NOTHING} about your policies.</p></section>
  return (
    <section className="fx-tile t59-sec r70-mine" aria-labelledby="r70-mine" data-retention="mine"><header className="r70-h"><div><h2 id="r70-mine">Your policies</h2><p>What’s staying on, and what isn’t. Only you and your leaders see this.</p></div>
      {p.risk.n > 0 && <Link className="fx-pillbtn" to={`${paths.clients()}?saving=1`}>Open the list</Link>}</header>
      <dl className="t23-kpis r70-six">
        <Tile k="risk" label="About to fall off" big={p.risk.n} money={p.risk} low={p.risk.n > 0} unread={!counted(d)} /><Tile k="off" label="Fell off this month" big={p.off.n} money={p.off} unread={!counted(d)} /><Tile k="saved" label="Saved this month" big={p.saved.n} money={p.saved} unread={!counted(d)} />
        {KEYS.map(k => { const x = p.pct[k]; return <Tile key={k} k={k} label={NAMES[k]} big={x.text} low={x.ok === false} small={x.kind === 'pct' ? goalWord(k, d.goals[k]) : x.why} /> })}</dl>
      <Read d={d} /></section>
  )
}
