import { useMemo, useState } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { Check, ChevronRight, CircleHelp, ListChecks, LogOut, Moon, Sun, UserRound, Users } from 'lucide-react'
import { OhvaraMark } from '../../components/ui/OhvaraMark'
import { useTheme } from '../../hooks/useTheme'
import { CHAPTERS, chaptersDone } from '../../lib/path1234.js'
import { planDay, planRules, streakOf } from '../../lib/plan1246.js'
import { avatarHue } from '../avatarHue'
import { initials, useNote } from '../kit'
import { usePhone } from '../m/phone'
import MRecruit from '../m/MRecruit1246'
import { paths } from '../paths'
import { sampleMine, sayForms } from '../formsSample1239.js'
import { FormsNudge } from '../RecruitForms1239'
import { Hello, Lately, LeadBar, OldLink } from '../Recruit1246'
import { Board, Days, Group, HelpSheet, LeaderCard, Line, News, Now, Step } from '../RecruitParts1246'
import { Ctx, TABS, groupDone, groupWord, groupsOf, portalOf, useRecruit } from '../recruitCtx1246.js'
import { CLASS46, NEWS46, RECRUITS46, sampleChange } from '../recruitSample1246.js'
import { beside } from './beside'
import { Btn, Card, Menu, Page } from './ui'

// P1296 — what a recruit sees, in the new look: their own short menu on the left (today, their steps, their info, their team), the bar on top with
// help, light or dark and them. The pages are P1246's own parts and sample days (first, day1, day5, behind …), so what they say and do is the same.
// A phone keeps its four tabs at the bottom.
const ICON = { today: Sun, steps: ListChecks, info: UserRound, team: Users }
export default function RecruitHome() {
  const { who } = useParams()
  return who === 'old' ? <OldLink /> : <Portal key={who} who={who} />
}
function Portal({ who }) {
  const { tab: t0, at = null } = useParams(), [q] = useSearchParams(), nav = useNavigate(), note = useNote(), phone = usePhone()
  const [raw, setMe] = useState(() => sampleMine(RECRUITS46[who] || RECRUITS46.day5)), [helping, setHelping] = useState(false), lead = q.get('as') === 'leader', tab = TABS.some(([k]) => k === t0) ? t0 : 'today'
  const c = useMemo(() => {
    const by = lead ? raw.leader.split(' ')[0] : null, to = (tab, at) => paths.recruit(who, { tab, at, leader: lead })
    const save = async (x, said) => { setMe(p => { const n = x.forms ? sayForms(p, x) : sampleChange(p, { ...x, by }); if (x.info && by) n.info_by = { ...p.info_by, ...Object.fromEntries(Object.keys(x.info).map(k => [k, by])) }; return n }); if (said) note(said) }
    return { ...portalOf({ me: raw, rules: {}, group: CLASS46, news: NEWS46 }, by), sample: true, note, save, to,
      go: (k, sub) => nav(to(k, sub)), look: i => nav(to('steps', i.stage)), help: () => setHelping(true), leave: () => nav(paths.recruitRow(who)), signOut: () => note('Sign out works once you sign in for real'),
      say: (said, n) => { save({ said, ...(said === 'finished' && n ? { chapters: n } : null) }); if (said === 'stuck') setHelping(true) },
      addFile: (kind, f) => setMe(p => ({ ...p, files: [{ id: `${kind}${p.files.length}`, kind, name: f.name, at: new Date().toISOString() }, ...p.files] })) }
  }, [raw, lead, who, nav, note])
  return <Ctx.Provider value={{ ...c, tab, at, helping, setHelping }}>{raw.hello && !lead ? <Hello /> : phone ? <MRecruit /> : <Desk />}</Ctx.Provider>
}

function Desk() {
  const c = useRecruit(), { me, tab, by, signOut } = c, [theme, setTheme] = useTheme(), dark = theme === 'dark', Lamp = dark ? Sun : Moon, lamp = dark ? 'Light mode' : 'Dark mode', [at, setAt] = useState(null), [open, setOpen] = useState(false), hue = `av-${avatarHue(me.name)}`, title = TABS.find(([k]) => k === tab)[1]
  return (
    <div className={`tp tp-app fx nw r46 is-recruit${by ? ' is-lead' : ''}`} data-recruit={tab}>
      <aside className="nw-rail" aria-label="Menu">
        <div className="nw-brandrow"><span className="nw-brand"><OhvaraMark height={26} back="var(--ov-mark-back)" front="var(--ov-mark-front)" /><b>ohvara</b></span></div>
        <nav aria-label="Pages">{TABS.map(([k, label]) => { const I = ICON[k]; return <Link key={k} to={c.to(k)} className={`nw-n${k === tab ? ' is-on' : ''}`} aria-current={k === tab ? 'page' : undefined} data-tab={k}><I size={18} aria-hidden="true" /><span>{label}</span></Link> })}</nav>
        <nav className="nw-low" aria-label="Help"><button type="button" className="nw-n" onClick={c.help} data-act="help"><CircleHelp size={18} aria-hidden="true" /><span>I need help</span></button></nav>
      </aside>
      <div className="nw-rt">
        {by && <LeadBar />}
        <header className="nw-top">
          <nav className="nw-crumb" aria-label="Where you are"><span>Ohvara</span><ChevronRight size={14} aria-hidden="true" /><b aria-current="page">{title}</b></nav>
          <div className="nw-mine">
            <button type="button" className="nw-ib" aria-label={lamp} data-tip={lamp} onClick={() => setTheme(dark ? 'light' : 'dark')} data-act="theme"><Lamp size={18} aria-hidden="true" /></button>
            <button type="button" className={`nw-me ${hue}`} aria-label={`Your account, ${me.name}`} aria-haspopup="menu" aria-expanded={open} onClick={e => { setAt(beside(e, 'under')); setOpen(true) }}>{initials(me.name)}</button>
          </div>
        </header>
        <div className="nw-col"><main className="nw-main tp-main fx-main" key={tab}>{tab === 'today' ? <Today /> : tab === 'steps' ? <Steps /> : tab === 'info' ? <Info /> : <Team />}</main></div>
      </div>
      <Menu open={open} onClose={() => setOpen(false)} at={at} label="Your account" className="is-mine" head={<header className="fx-menu-h"><span className={`fx-av ${hue}`}>{initials(me.name)}</span><span className="tp-grow"><b>{me.name}</b><small>Getting licensed</small></span></header>} rows={by ? [{ key: 'close', icon: LogOut, label: 'Close their portal', onClick: c.leave }] : [{ key: 'signout', icon: LogOut, label: 'Sign out', danger: true, onClick: signOut }]} />
      <HelpSheet open={c.helping} onClose={() => c.setHelping(false)} />
    </div>
  )
}

function Today() {
  const c = useRecruit(), { me, t, rules } = c, r = planRules(rules, me), day = planDay(me), run = streakOf(me), studying = !!me.dates.course_start && ['start', 'course', 'test'].includes(t.next?.stage)
  const n = [t.view.step && ['blue', 'Step', t.view.step.n, `of ${t.view.step.of}, ${t.view.step.label.toLowerCase()}`], day && day <= r.days && ['gray', 'Day', day, `of ${r.days}`], me.course && ['green', 'Chapters done', chaptersDone(me.course), `of ${CHAPTERS}`], run > 1 && ['green', 'Days in a row', run, 'keep it going']].filter(Boolean)
  return (
    <Page title="Today" n={me.name.split(' ')[0]} tabbed={false} className="nw-r-today">
      {n.length > 0 && <div className="nw-stats is-4" aria-label="Where you are" style={{ gridTemplateColumns: `repeat(${n.length}, minmax(0, 1fr))` }}>{n.map(([color, k, v, small]) => <div key={k} className={`nl-fill nl-${color} nw-st`}><span className="nw-st-l">{k}</span><span className="nw-fig">{v}</span><span className="nw-mini">{small}</span></div>)}</div>}
      <div className="nw-two"><div className="nw-stack"><Now /><Card title="Your seven steps" sub={t.view.step ? 'Tap any step to look' : 'All done'}><Line onPick={k => c.go('steps', k)} /></Card></div>
        <div className="nw-side is-flat"><FormsNudge /><Card title="Your leader"><LeaderCard /></Card>{studying ? <Card title={r.days === 14 ? 'Your two weeks' : `Your ${r.days} days`}><Days /></Card> : <Card title="Done so far"><Lately /></Card>}</div></div>
    </Page>
  )
}
// A list on the left and what's picked on the right: My steps and My info.
const Pick = ({ rows, on, onPick }) => <Card className="nw-r-pick"><ol>{rows.map(x => <li key={x.key}><button type="button" className={`tp-bare${x.key === on ? ' is-on' : ''} is-${x.state}`} aria-current={x.key === on ? 'true' : undefined} onClick={() => onPick(x.key)}><i aria-hidden="true">{x.state === 'done' ? <Check size={15} /> : x.n}</i><span><b>{x.label}</b><small>{x.small}</small></span></button></li>)}</ol></Card>
function Steps() {
  const { t, at, go, me } = useRecruit(), list = t.view.stages, s = list.find(x => x.key === at) || list.find(x => x.state === 'now') || list.at(-1)
  return (
    <Page title="My steps" n={t.view.step ? `${t.view.step.n} of ${t.view.step.of}` : 'all done'} tabbed={false}>
      <div className="nw-r-split"><Pick on={s.key} onPick={k => go('steps', k)} rows={list.map((x, i) => ({ key: x.key, n: i + 1, state: x.state, label: x.label, small: x.state === 'done' ? 'Done' : x.state === 'now' ? 'You’re here' : 'Later' }))} />
        <Card key={s.key} title={s.label} sub={s.state === 'later' ? 'Have a look. It opens when you get here.' : s.key === 'course' && s.state === 'now' ? `${chaptersDone(me.course)} of ${CHAPTERS} chapters done` : `${s.done} of ${s.of} done`} className="nw-r-pane"><ul className="r46-steps">{s.items.map(i => <Step key={i.key} i={i} />)}</ul></Card></div>
    </Page>
  )
}
function Info() {
  const { me, at, go } = useRecruit(), all = groupsOf(me), g = all.find(x => x.key === at) || all.find(x => !x.later && !groupDone(x, me)) || all[0], next = all[all.indexOf(g) + 1], done = all.filter(x => groupDone(x, me)).length
  return (
    <Page title="My info" n={`${done} of ${all.length} done`} tabbed={false}>
      <div className="nw-r-split"><Pick on={g.key} onPick={k => go('info', k)} rows={all.map((x, i) => ({ key: x.key, n: i + 1, state: groupDone(x, me) ? 'done' : 'later', label: x.label, small: groupWord(x, me) }))} />
        <Card key={g.key} className="nw-r-pane"><Group g={g} next={g.f || g.key === 'share' || (g.key === 'before' && me.before) ? next : null} onNext={() => go('info', next.key)} /></Card></div>
    </Page>
  )
}
function Team() {
  const { me, help } = useRecruit()
  return (
    <Page title="My team" n={me.team} tabbed={false} tools={<Btn icon={CircleHelp} onClick={help}>I need help</Btn>}>
      <div className="nw-two"><Card title="Who’s furthest" sub="Everyone in the course right now"><Board /></Card><div className="nw-side is-flat"><Card title="Your leader"><LeaderCard><p className="r46-q">Call or tap I need help. No question is too small.</p></LeaderCard></Card><Card title="From the team"><News /></Card></div></div>
    </Page>
  )
}
