import { Check } from 'lucide-react'
import { Chip } from './kit'
import { Pair } from './Pair1181'
import { useJoinTeam, joinCard, useBuildTeam } from './teamJoin1180'
import { JoinSheet, JoinSteps } from './Join1232'
import { StartDrawer } from './Agency1131'
import { useDataSource } from './data'
import { useMyTeam } from './useMyTeam'
import { useAgency } from './useAgency'
import { isOn, isHouse } from '../lib/agency1131.js'
import './join1232.css'

// P1232 — the two cards side by side (stacked on a phone): Join our team, Build your own team. Each has its own colour,
// icon, words and one button. `join` / `build` false hides one. phone = the app's look; web = where "start" goes there.
function Card({ c, phone, children }) {
  if (!c) return null
  const Icon = c.icon
  const btn = a => { const I = a.icon; return <button key={a.key} type="button" disabled={c.busy} onClick={a.onClick} data-team-act={a.key} className={phone ? `ma-pillbtn is-sm ma-press${a.main ? ` is-tone is-${c.phoneTone}` : ''}` : a.main ? 'tp-primary fx-accent' : 'tp-btn ov-ghost'}>{I && <I size={15} aria-hidden="true" />}{a.label}</button> }
  return (
    <section className={`j32-card is-${c.k}${phone ? ' is-phone ma-ban' : ' fx-tile'}`} data-product={c.k} data-state={c.state} aria-label={c.title}>
      <header><span className="j32-ic"><Icon size={20} aria-hidden="true" /></span><h3>{c.title}</h3><span className="j32-price"><b className="tp-money">{c.price}</b>{c.per}</span></header>
      {c.chip && <span className="j32-chip"><Chip tone={c.chip[0]}>{c.chip[1]}</Chip></span>}
      <p className="j32-who">{c.who}</p>
      {c.gets && <ul className="j32-gets">{c.gets.map(g => <li key={g}><Check size={15} aria-hidden="true" />{g}</li>)}</ul>}
      {children}
      {c.actions.length > 0 && <div className="j32-acts">{c.actions.length > 1 ? <Pair block={phone}>{c.actions.map(btn)}</Pair> : c.actions.map(btn)}</div>}
    </section>
  )
}

export function TeamCards({ phone = false, canPay = true, showJoin = true, showBuild = true, onWeb = null }) {
  const join = useJoinTeam()
  const build = useBuildTeam({ canPay })
  const jc = showJoin && !join.loading ? joinCard(join) : null
  const web = !canPay && onWeb && build.canStart
  const bc = !showBuild ? null : web ? { ...build.card, actions: [{ key: 'start', label: build.prev ? 'Start my team again' : 'Start your team', main: true, onClick: onWeb }] } : build.card
  if (!jc && !bc) return null
  return (
    <div className={`j32-pair${phone ? ' is-phone' : ''}`} data-team-cards>
      <Card c={jc && { ...jc, busy: join.busy }} phone={phone}><JoinSteps state={join.state} /></Card>
      <Card c={bc && { ...bc, busy: build.busy }} phone={phone}>{!canPay && !onWeb && build.canStart && <p className="j32-web">Teams are started on the Ohvara website.</p>}</Card>
      <JoinSheet join={join} />
      {canPay && <StartDrawer open={build.open} onClose={() => build.setOpen(false)} prev={build.prev} card={build.saved} price={build.price} />}
    </div>
  )
}

// Settings › Billing: the same two cards, only for an agent on no team (an owner sees Join alone).
export function TeamChoice() {
  const real = useDataSource() === 'real'
  const { data: mine } = useMyTeam()
  const { data: a } = useAgency()
  if (!a || a.member || (real && (!mine || mine.team))) return null
  const own = a.team && isOn(a.team.status)
  if (own && isHouse(a.team)) return null
  return <TeamCards showBuild={!own} />
}
