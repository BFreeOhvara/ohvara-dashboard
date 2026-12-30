import { useState } from 'react'
import { ChevronDown, ChevronRight, X } from 'lucide-react'
import { Avatar, Chip, Drawer, Empty, Seg } from './kit'
import { LogoWait } from '../components/shared/Loader'
import { PageError } from '../components/shared/PageError'
import { ap } from '../lib/team1120'
import { shortDate } from '../lib/tracker1223.js'
import { whenWord } from '../lib/door1237.js'
import { clientWord } from '../lib/doorPolicies1240.js'
import { SUB_PERIODS, carriersWord, hasSubs, policiesWord, policyState, stageWord, standsOf, statesWord, subOf, subWord, submittedBy, sumOf } from '../lib/eterna1289.js'
import { useEternaPerson } from './useEternaPerson1289'
import './eterna1289.css'

// P1289 (Brayden, Dec 30): "I want to show all the info from my Eterna, the agents that we already have in Eterna, their submitted and all
// that stuff." The parts of the Agents page that show it: what the team submitted, the people who came in by themselves, and each person's
// policies. All of it is only what Eterna has (lib/eterna1289.js); the Leaderboard stays on deals from Ohvara and WhatsApp.
const LINES = 8 // policies shown before Show all

// Leaders read it once: how many came in with the first read.
export function CameLine({ n, busy, onShow, onClose }) {
  return (
    <div className="fx-tile e89-came" data-came={n}>
      <p><b>{n} {n === 1 ? 'person' : 'people'} came in from Eterna.</b> Nobody got a message about it.</p>
      <button type="button" className="fx-pillbtn" disabled={busy} onClick={onShow} data-came-show>See them</button>
      <button type="button" className="e89-x" disabled={busy} onClick={onClose} aria-label="Close" data-came-close><X size={16} aria-hidden="true" /></button>
    </div>
  )
}

// What the whole team submitted, on top of the page. A tap has it by person; that list adds up to this number.
export function SubmittedCard({ e, people, left, period, onPeriod, onOpen }) {
  const [open, setOpen] = useState(false)
  const t = sumOf(e, period), list = submittedBy(e, period, people, left), off = Number(e.off?.[period]) || 0
  const pick = <Seg label="Submitted in Eterna" role="radiogroup" options={SUB_PERIODS.map(([key, label]) => ({ key, label }))} value={period} onChange={onPeriod} />
  return (
    <section className="fx-tile e89-card" aria-labelledby="e89-h" data-submitted={period} data-n={t.n} data-ap={t.ap}>
      <header><h3 id="e89-h">Submitted in Eterna</h3>{pick}</header>
      <button type="button" className="e89-sum" disabled={!list.length} onClick={() => setOpen(true)} data-submitted-open aria-label={`${policiesWord(t.n)}, ${ap(t.ap)} AP submitted in Eterna. See it by person`}>
        <span><b className="tm-mono">{t.n}</b> {t.n === 1 ? 'policy' : 'policies'}</span><span><b className="tp-money">{ap(t.ap)}</b> AP</span>
        {list.length > 0 && <span className="e89-go">By person<ChevronRight size={16} aria-hidden="true" /></span>}
      </button>
      <p className="t23-src">{e.read ? `Everyone in Eterna, updated ${whenWord(e.read)}. ` : 'Shows after Eterna’s next read. '}The Leaderboard counts deals from Ohvara and WhatsApp instead.</p>
      <Drawer open={open} onClose={() => setOpen(false)} title="Submitted in Eterna" sub={`${policiesWord(t.n)}, ${ap(t.ap)} AP`}>
        <div className="t23-p" data-submitted-list={list.length}>
          {pick}
          {!list.length ? <Empty title="Nothing submitted" sub="Pick another time to look at." /> : <ul className="e89-by">{list.map(r => {
            const line = <><Avatar name={r.name} id={r.hue || r.id} /><span className="tp-grow"><b>{r.name}</b>{r.gone && <Chip tone="mute">Left the team</Chip>}<small>{policiesWord(r.n)}</small></span><b className="tp-money">{ap(r.ap)}</b></>
            return <li key={r.id} data-by={r.id} data-n={r.n} data-ap={r.ap}>{r.open ? <button type="button" onClick={() => { setOpen(false); onOpen(r.open) }}>{line}<ChevronRight size={16} aria-hidden="true" /></button> : <div>{line}</div>}</li>
          })}</ul>}
          <p className="t23-src">By the day it was submitted, whatever became of it since.{off > 0 && ` ${policiesWord(off)} of it ${off === 1 ? 'is' : 'are'} from people who left the team.`} What the owner of the Eterna sign-in sold isn’t counted here.</p>
        </div>
      </Drawer>
    </section>
  )
}

// One person's number on their row, for the time picked on the card.
export const SubCell = ({ s }) => <span className={`e89-cell${s.n ? '' : ' t44-none'}`}>{s.n ? <><b className="tp-money">{ap(s.ap)}</b><small>{policiesWord(s.n)}</small></> : '—'}</span>

// Somebody who came in from Eterna: the same row as everybody's, without a status. Nobody judges them until a leader follows them.
export function QuietRow({ p, e, period, phone, onOpen }) {
  const subs = hasSubs(e), s = subOf(e, p.id, period), w = standsOf(p), cars = carriersWord(p), stage = `${stageWord(p)} · From Eterna`
  return (
    <li>
      <button type="button" className={`t30t-r is-lic is-quiet${subs ? ' has-sub' : ''}`} onClick={onOpen} data-person={p.id} data-quiet={p.gone ? 'gone' : p.moved || ''} aria-label={`${p.name}, from Eterna. ${w.word}${w.small ? `, ${w.small}` : ''}${subs ? `. ${subWord(s) || 'Nothing submitted in that time'}` : ''}`}>
        <span className="t30-p"><Avatar name={p.name} id={p.id} /><span><b>{p.name}</b><small>{stage}</small></span></span>
        <span className="t30t-why is-none"><span><i aria-hidden="true" />{w.word}</span>{w.small && <small>{w.small}</small>}</span>
        {phone ? <>
          {subs && s.n > 0 && <span className="t30-ap tp-money">{ap(s.ap)}</span>}
          {subs && s.n > 0 && <small className="t30t-facts">{policiesWord(s.n)} in Eterna{cars && w.small !== cars && ` · ${cars}`}</small>}
        </> : <>
          <span className="t30-now is-none" title="No portal account">—</span>
          <span className={p.sent || p.done ? '' : 't44-none'}>{p.sent ? `${p.sent} waiting` : p.done ? `${p.done} done` : '—'}</span>
          <span className={`tm-mono${p.close == null ? ' t44-none' : ''}`}>{p.close != null ? `${p.close}%` : '—'}</span>
          <span className="t44-none">—</span><span className="t44-none">—</span>
          {subs && <SubCell s={s} />}
        </>}
        <ChevronRight size={16} aria-hidden="true" className="t23-go" />
      </button>
    </li>
  )
}

// The ones worth a look, then one closed line for everybody else.
export function QuietLists({ near, more, open, onToggle, e, period, phone, onOpen, first = 40 }) {
  const [full, setFull] = useState(false)
  const row = p => <QuietRow key={p.id} p={p} e={e} period={period} phone={phone} onOpen={() => onOpen(p.id)} />
  const list = l => { const s = full ? l : l.slice(0, first); return <><ul className="t30-rows t23-list30">{s.map(row)}</ul>{s.length < l.length && <button type="button" className="t30-all" onClick={() => setFull(true)}>Show all {l.length} people</button>}</> }
  return <>
    {near.length > 0 && <div data-view-list="eterna" data-n={near.length}>
      <h3 className="t30t-gh e89-gh">Also in Eterna<span className="tm-mono">{near.length}</span><small>Sold or moved a step in the last 60 days. They don’t count on the team until you follow them.</small></h3>{list(near)}</div>}
    {more.length > 0 && <div className="e89-more" data-view-list="more"><button type="button" className="t23-fold" aria-expanded={open} onClick={onToggle} data-more={more.length}>{more.length} more from Eterna<ChevronDown size={14} aria-hidden="true" /></button>{open && list(more)}</div>}
  </>
}

// ── One person ───────────────────────────────────────────────────────────────────────────────────────────────────────
export function Submitted({ e, id }) {
  if (!hasSubs(e)) return null
  return (
    <section className="t23-sec" aria-labelledby="e89-sub" data-person-submitted><h3 id="e89-sub">Submitted in Eterna</h3>
      <dl className="t23-kpis e89-kpis">{SUB_PERIODS.map(([k, label]) => { const s = subOf(e, id, k); return <div key={k} data-sub={k} data-n={s.n} data-ap={s.ap}><dt>{label}</dt><dd className="tp-money">{ap(s.ap)}</dd><small>{policiesWord(s.n)}</small></div> })}</dl>
    </section>
  )
}
export function Policies({ list }) {
  const [all, setAll] = useState(false), shown = all ? list : list.slice(0, LINES)
  if (!list.length) return <p className="t23-src">No policies in Eterna yet.</p>
  return <>
    <ul className="t23-cars e89-pol">{shown.map(x => { const st = policyState(x); return (
      <li key={x.id} data-policy={x.cls}><span className="tp-grow"><b>{clientWord(x)}</b><small>{[x.carrier, x.product].filter(Boolean).join(', ')}</small><small>{[x.sold ? `Submitted ${shortDate(x.sold)}` : null, x.gone && `Eterna stopped showing it ${shortDate(x.gone)}`].filter(Boolean).join(' · ')}</small></span>
        <span className="e89-end"><b className="tp-money">{x.ap != null ? ap(x.ap) : '—'}</b><Chip tone={st.tone}>{st.word}</Chip></span></li>) })}</ul>
    {shown.length < list.length && <button type="button" className="t30-all" onClick={() => setAll(true)}>Show all {list.length} policies</button>}
  </>
}

// On the page of somebody who's on the team: what they submitted there, and every policy when it's asked for.
export function InEterna({ row, e, api, busy, onUndo }) {
  const [open, setOpen] = useState(false), { d, err, load } = useEternaPerson(api, row.id, open)
  const n = subOf(e, row.id, 'all').n, gone = e.gone?.[row.id], facts = statesWord(row.program, row.states), fresh = (e.fresh || []).includes(row.id)
  return <>
    {fresh && <p className="t23-src e89-fresh" data-followed>They came in from Eterna, and you follow them now. <button type="button" className="fx-pillbtn" disabled={busy} onClick={onUndo} data-follow-undo>Undo</button></p>}
    {(n > 0 || gone) && <Submitted e={e} id={row.id} />}
    {(n > 0 || gone || facts.length > 0) && <section className="t23-sec e89-in" aria-label="In Eterna" data-in-eterna>
      {gone && <p className="t23-src" data-gone><Chip tone="mute">Gone from Eterna</Chip> Since {shortDate(gone)}. Everything we had stays here.</p>}
      {facts.map(t => <p key={t} className="t23-src">{t}</p>)}
      {n > 0 && <div><button type="button" className="t23-fold" aria-expanded={open} onClick={() => setOpen(o => !o)} data-every-policy={n}>Every policy ({n})<ChevronDown size={14} aria-hidden="true" /></button>
        {open && (err ? <PageError part onRetry={load} /> : !d ? <LogoWait h={80} onRetry={load} /> : <Policies list={d.policies} />)}</div>}
    </section>}
  </>
}
