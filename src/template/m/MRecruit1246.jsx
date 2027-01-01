import { useCallback, useLayoutEffect, useRef, useState } from 'react'
import { Check, ChevronRight, ListChecks, Sun as Today_, UserRound, Users } from 'lucide-react'
import { CHAPTERS, chaptersDone } from '../../lib/path1234.js'
import { planRules } from '../../lib/plan1246.js'
import { Board, CarriersBox, Days, Group, HelpSheet, LeaderCard, Line, News, Now, Step } from '../RecruitParts1246'
import { FormsNudge } from '../RecruitForms1239'
import { MyLeft } from '../Packet1301'
import { TABS, groupDone, groupWord, groupsOf, nextGroup, showCarriers, useRecruit } from '../recruitCtx1246.js'
import { Lately, LeadBar } from '../Recruit1246'
import { useTheme } from '../../hooks/useTheme'
import { BottomSheet, useStill } from './AppKit'
import { useTabSwipe } from './useTabSwipe'

// P1246 — the recruit portal on a phone: its own build on the phone app's frame. Four tabs along the bottom, swipe between them.
const ICON = { today: Today_, steps: ListChecks, info: UserRound, team: Users }
const PAGE = { today: TodayPage, steps: StepsPage, info: InfoPage, team: TeamPage }
export default function MRecruit() {
  const c = useRecruit(), keys = TABS.map(([k]) => k), idx = keys.indexOf(c.tab), still = useStill()
  useTheme()
  const view = useRef(null), track = useRef(null), bar = useRef(null)
  const { go } = c
  const onSwitch = useCallback(n => go(TABS[n][0]), [go])
  const { onClickCapture } = useTabSwipe({ viewRef: view, trackRef: track, barRef: bar, idx, count: 4, onSwitch })
  useLayoutEffect(() => { view.current?.querySelector('.ma-page.is-on')?.scrollTo({ top: 0 }) }, [c.tab])
  return <div className={`tp fx ma r46 is-phone${still ? ' is-still' : ''}${c.by ? ' is-lead' : ''}`} data-recruit={c.tab}>
    <div className="tp-sky" aria-hidden="true" />{c.by && <LeadBar />}
    <div className="ma-viewport" ref={view} onClickCapture={onClickCapture} onDragStart={e => e.preventDefault()}><div className="ma-track" ref={track} style={{ transform: `translate3d(calc(${-idx * 100}% + 0px), 0, 0)`, transition: still ? 'none' : undefined }}>
      {keys.map((k, i) => { const P = PAGE[k]; return <section key={k} className={`ma-page${i === idx ? ' is-on' : ''}`} data-ma-scroll aria-hidden={i !== idx} inert={i !== idx || undefined} aria-label={TABS[i][1]}>{Math.abs(i - idx) <= 1 && <P />}</section> })}
    </div></div>
    <nav className="ma-tabbar r46-tabs" aria-label="Pages" ref={bar} style={{ '--n': 4, '--p': idx }}><i className="ma-tab-hl" aria-hidden="true" />{TABS.map(([k, l]) => { const I = ICON[k], on = k === c.tab; return <button key={k} type="button" className={`ma-tab${on ? ' is-on' : ''}`} aria-current={on ? 'page' : undefined} onClick={() => go(k)}><I size={22} strokeWidth={on ? 2.2 : 1.9} aria-hidden="true" /><span>{l}</span></button> })}</nav>
    <HelpSheet open={c.helping} onClose={() => c.setHelping(false)} />
  </div>
}
const Top = ({ title, sub }) => <div className="ma-top"><span className="ma-grow"><h1>{title}</h1>{sub && <small>{sub}</small>}</span></div>
const H = ({ children, side }) => <div className="ma-h2"><h2>{children}</h2>{side && <span>{side}</span>}</div>
const Card = ({ children, className = '' }) => <section className={`r46-card ${className}`}>{children}</section>

function TodayPage() {
  const c = useRecruit(), { me, t, rules, run } = c, r = planRules(rules, me)
  const studying = !!me.dates.course_start && ['start', 'course', 'test'].includes(t.next?.stage)
  return <><Top title="Today" sub={run > 1 ? `${run} days in a row` : c.where} /><Now /><FormsNudge /><MyLeft />
    {showCarriers(c) && <><H>Your carriers</H><Card><CarriersBox /></Card></>}
    <H side={t.view.step ? `${t.view.step.n} of ${t.view.step.of}` : 'All done'}>Your steps</H><Card><Line onPick={k => c.go('steps', k)} />{t.view.step && <p className="r46-here">You’re on <b>{t.view.step.label}</b></p>}</Card>
    <div className="r46-gap" /><Card><LeaderCard /></Card>
    {studying ? <><H side={`${chaptersDone(me.course)} of ${CHAPTERS} chapters`}>{r.days === 14 ? 'Your two weeks' : `Your ${r.days} days`}</H><Card><Days /></Card></> : <><H>Done so far</H><Card><Lately /></Card></>}</>
}
function StepsPage() {
  const { t, at, go, tab } = useRecruit(), list = t.view.stages
  const on = tab === 'steps' && at !== 'none' ? list.find(x => x.key === at) || list.find(x => x.state === 'now') : null
  return <><Top title="My steps" sub={t.view.step ? `Step ${t.view.step.n} of ${t.view.step.of}` : 'All done'} /><ol className="r46-acc">{list.map((x, n) => <li key={x.key} className={`r46-card is-${x.state}`}>
    <button type="button" aria-expanded={x === on} onClick={() => go('steps', x === on ? 'none' : x.key)}><i>{x.state === 'done' ? <Check size={15} aria-hidden="true" /> : n + 1}</i><span><b>{x.label}</b><small>{x.state === 'done' ? 'Done' : x.state === 'now' ? 'You’re here' : 'Later. Have a look.'}</small></span><ChevronRight size={18} aria-hidden="true" /></button>
    {x === on && <ul className="r46-steps">{x.items.map(i => <Step key={i.key} i={i} />)}</ul>}</li>)}</ol></>
}
function InfoPage() {
  const { me, at, tab, go, by, sample, signOut, addPassword, deleteMe } = useRecruit(), GROUPS = groupsOf(me), [pick, setPick] = useState(null)
  const g = GROUPS.find(x => x.key === (pick ?? (tab === 'info' ? at : null)))
  const close = () => { setPick(''); if (at) go('info') }
  return <><Top title="My info" sub="A few questions at a time" /><Card className="is-list">{GROUPS.map(x => <button key={x.key} type="button" className="r46-row" onClick={() => setPick(x.key)} data-row={x.key}><i className={groupDone(x, me) ? 'is-done' : ''}>{groupDone(x, me) && <Check size={14} aria-hidden="true" />}</i><span><b>{x.label}</b><small>{groupWord(x, me)}</small></span><ChevronRight size={18} aria-hidden="true" /></button>)}</Card>
    {!by && !sample && <div className="r46-acct">{addPassword && <button type="button" className="r46-text" onClick={addPassword} data-add-password>Add a password</button>}<button type="button" className="r46-text" onClick={signOut} data-sign-out>Sign out</button>{deleteMe && <button type="button" className="r46-text" onClick={deleteMe} data-delete-account>Delete my account</button>}</div>}
    <BottomSheet open={!!g} onClose={close} label={g?.label || ''}><div className="r46-sheet">{g && <Group key={g.key} g={g} next={nextGroup(g, me)} onNext={() => setPick(nextGroup(g, me).key)} onDone={() => { setPick(''); go('today') }} />}</div></BottomSheet></>
}
function TeamPage() {
  return <><Top title="My team" sub={useRecruit().me.team} /><Card><LeaderCard /></Card><H>From the team</H><Card><News /></Card><H>Who’s furthest</H><Card><Board /></Card></>
}
