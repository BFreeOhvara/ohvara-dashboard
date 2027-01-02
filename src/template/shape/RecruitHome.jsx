import { useMemo, useState } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { Check, ChevronRight, CircleHelp, ListChecks, LogOut, Menu as MenuIcon, Moon, Sun, SunMedium, UserRound, Users } from 'lucide-react'
import { useTheme } from '../../hooks/useTheme'
import { CHAPTERS, chaptersDone } from '../../lib/path1234.js'
import { planDay, planRules } from '../../lib/plan1246.js'
import { Drawer, initials, useNote } from '../kit'
import { usePhone } from '../m/phone'
import { paths } from '../paths'
import { sampleMine, sayForms } from '../formsSample1239.js'
import { FormsNudge } from '../RecruitForms1239'
import { MyLeft } from '../Packet1301'
import { Hello, Lately, LeadBar, OldLink } from '../Recruit1246'
import { Board, CarriersBox, Days, Group, HelpSheet, LeaderCard, Line, News, Now, Step } from '../RecruitParts1246'
import { Ctx, TABS, groupDone, groupWord, groupsOf, nextGroup, portalOf, showCarriers, stepsTitle, stuckOn, useRecruit, whoWord } from '../recruitCtx1246.js'
import { CLASS46, NEWS46, RECRUITS46, sampleChange } from '../recruitSample1246.js'
import { beside } from './beside'
import Side, { Bird, Me, You } from './Side'
import { Card, Menu, Page, Stat } from './ui'

// P1299 — what a recruit sees, in the same frame as everybody: Today, My steps, My info and My team on the left and them at the bottom of it (light or
// dark, sign out), and I need help on top. On a phone the four are at the bottom with Menu. The pages are P1246's own parts and sample days (first, day1,
// day5, behind …), so what they say and do is the same. On a phone a step opens under itself and a part of My info comes up from the bottom.
const ICON = { today: Sun, steps: ListChecks, info: UserRound, team: Users }
export default function RecruitHome() {
  const { who } = useParams()
  return who === 'old' ? <OldLink /> : <Portal key={who} who={who} />
}
function Portal({ who }) {
  const { tab: t0, at = null } = useParams(), [q] = useSearchParams(), nav = useNavigate(), note = useNote()
  const [raw, setMe] = useState(() => sampleMine(RECRUITS46[who] || RECRUITS46.day5)), [helping, setHelping] = useState(false), lead = q.get('as') === 'leader', tab = TABS.some(([k]) => k === t0) ? t0 : 'today'
  const c = useMemo(() => {
    const by = lead ? raw.leader.split(' ')[0] : null, to = (tab, at) => paths.recruit(who, { tab, at, leader: lead })
    const save = async (x, said) => { setMe(p => { const n = x.forms ? sayForms(p, x) : sampleChange(p, { ...x, by }); if (x.info && by) n.info_by = { ...p.info_by, ...Object.fromEntries(Object.keys(x.info).map(k => [k, by])) }; return n }); if (said) note(said) }
    const p = portalOf({ me: raw, rules: {}, group: CLASS46, news: NEWS46 }, by)
    return { ...p, sample: true, note, save, to,
      go: (k, sub) => nav(to(k, sub)), look: i => nav(to('steps', i.stage)), help: () => setHelping(true), leave: () => nav(paths.recruitRow(who)), signOut: () => note('Sign out works once you sign in for real'),
      say: (said, n) => { save({ said, ...(said === 'finished' && n ? { chapters: n } : null), ...(said === 'stuck' ? { stuck: stuckOn(p.t, n) } : null) }); if (said === 'stuck') setHelping('stuck') },
      addFile: (kind, f) => setMe(p => ({ ...p, files: [{ id: `${kind}${p.files.length}`, kind, name: f.name, at: new Date().toISOString() }, ...p.files] })) }
  }, [raw, lead, who, nav, note])
  return <Ctx.Provider value={{ ...c, tab, at, helping, setHelping }}>{raw.hello && !lead ? <Hello /> : <Desk />}</Ctx.Provider>
}

function Desk() {
  const c = useRecruit(), { me, tab, by, signOut } = c, phone = usePhone(), [theme, setTheme] = useTheme(), dark = theme === 'dark', [at, setAt] = useState(null), [open, setOpen] = useState(false), page = { today: Today, steps: Steps, info: Info, team: Team }, P = page[tab]
  const lines = TABS.map(([k, label]) => ({ k, label, to: c.to(k), icon: ICON[k] })), show = e => { setAt(beside(e, 'above')); setOpen(true) }, you = { name: me.name, two: initials(me.name), role: whoWord(me), 'aria-expanded': open }
  const flip = () => setTheme(dark ? 'light' : 'dark'), mine = [
    phone && { key: 'theme', icon: dark ? SunMedium : Moon, label: dark ? 'Light mode' : 'Dark mode', onClick: flip }, phone && { key: 'l1', line: true },
    by ? { key: 'close', icon: LogOut, label: 'Close their portal', onClick: c.leave } : { key: 'signout', icon: LogOut, label: 'Sign out', danger: true, onClick: signOut },
  ].filter(Boolean)
  return (
    <div className={`tp tp-app fx nw r46 is-recruit${by ? ' is-lead' : ''}`} data-recruit={tab}>
      {!phone && <Side lines={lines} lit={tab} home={false} you={<You {...you} onClick={show} />} />}
      <div className="nw-rt">
        <header className="nw-top">
          {phone ? <span className="nw-brand"><Bird size={24} /><b>ohvara</b></span> : <p className="nw-crumb"><span>Ohvara</span><ChevronRight size={15} aria-hidden="true" /><b>{lines.find(l => l.k === tab)?.label}</b></p>}
          <div className="nw-mine"><button type="button" className="nw-help" onClick={c.help} data-act="help"><CircleHelp size={18} aria-hidden="true" />I need help</button>
            {!phone && <button type="button" className="nw-ib" aria-label={dark ? 'Light mode' : 'Dark mode'} data-tip={dark ? 'Light mode' : 'Dark mode'} onClick={flip} data-act="theme">{dark ? <SunMedium size={19} aria-hidden="true" /> : <Moon size={19} aria-hidden="true" />}</button>}
            <Me {...you} onClick={e => { setAt(beside(e, 'below')); setOpen(true) }} /></div>
        </header>
        <div className="nw-deck"><div className="nw-col">
          {by && <LeadBar />}
          <div className="nw-scroll" key={tab}><div className="nw-sheet"><main className="nw-main tp-main fx-main"><P /></main></div></div>
        </div></div>
      </div>
      {phone && <nav className="nw-bar" aria-label="Pages">{lines.map(({ k, to, icon: I, label }) => <Link key={k} to={to} className={`nw-bt${k === tab && !open ? ' is-on' : ''}`} aria-current={k === tab ? 'page' : undefined} data-tab={k}><I size={22} aria-hidden="true" />{label}</Link>)}
        <button type="button" className={`nw-bt${open ? ' is-on' : ''}`} aria-haspopup="menu" aria-expanded={open} onClick={show} data-act="menu"><MenuIcon size={22} aria-hidden="true" />Menu</button></nav>}
      <Menu open={open} onClose={() => setOpen(false)} at={at} label="Your account" className="is-mine" rows={mine} head={phone ? <header className="fx-menu-h"><span className="fx-av nw-av">{initials(me.name)}</span><span className="tp-grow"><b>{me.name}</b><small>{whoWord(me)}</small></span></header> : null} />
      <HelpSheet open={c.helping} onClose={() => c.setHelping(false)} />
    </div>
  )
}

function Today() {
  const c = useRecruit(), { me, t, rules, run } = c, r = planRules(rules, me), day = planDay(me), studying = !!me.dates.course_start && ['start', 'course', 'test'].includes(t.next?.stage)
  const n = [t.view.step && [null, 'Step', t.view.step.n, `of ${t.view.step.of}, ${t.view.step.label.toLowerCase()}`], day && day <= r.days && [null, 'Day', day, `of ${r.days}`], me.course && [null, 'Chapters done', chaptersDone(me.course), `of ${CHAPTERS}`], run > 1 && [null, 'Days in a row', run, 'keep it going']].filter(Boolean)
  return (
    <Page title="Today" n={me.name.split(' ')[0]} className="nw-r-today">
      <Now />{n.length > 0 && <div className="nw-stats is-4 nw-r-n" aria-label="Where you are" style={{ '--n': n.length }}>{n.map(([color, k, v, small]) => <Stat key={k} color={color} title={k} fig={v} small={small} />)}</div>}<div className="nw-two"><Card title={stepsTitle(t)} sub={t.view.step ? 'Tap any step to look' : 'All done'}><Line onPick={k => c.go('steps', k)} /><div className="nw-r-left"><FormsNudge /><MyLeft /></div></Card>
        <div className="nw-side is-flat"><Card title="Your leader"><LeaderCard /></Card>{showCarriers(c) && <Card title="Your carriers"><CarriersBox /></Card>}{studying ? <Card title={r.days === 14 ? 'Your two weeks' : `Your ${r.days} days`}><Days /></Card> : <Card title="Done so far"><Lately /></Card>}</div></div>
    </Page>
  )
}
// A list on the left and what's picked on the right: My steps and My info.
const Pick = ({ rows, on, onPick, pane = null }) => <Card className="nw-r-pick"><ol>{rows.map(x => <li key={x.key}><button type="button" className={`tp-bare${x.key === on ? ' is-on' : ''} is-${x.state}`} aria-current={x.key === on ? 'true' : undefined} onClick={() => onPick(x.key)}><i aria-hidden="true">{x.state === 'done' ? <Check size={15} /> : x.n}</i><span><b>{x.label}</b><small>{x.small}</small></span></button>{pane && x.key === on && <div className="nw-r-in">{pane}</div>}</li>)}</ol></Card>
function Steps() {
  const { t, at, go, me } = useRecruit(), phone = usePhone(), list = t.view.stages, s = at === 'none' && phone ? null : list.find(x => x.key === at) || list.find(x => x.state === 'now') || list.at(-1)
  const small = s && (s.state === 'later' ? 'Have a look. It opens when you get here.' : s.key === 'course' && s.state === 'now' ? `${chaptersDone(me.course)} of ${CHAPTERS} chapters done` : `${s.done} of ${s.of} done`), items = s && <ul className="r46-steps">{s.items.map(i => <Step key={i.key} i={i} />)}</ul>
  return (
    <Page title="My steps" n={t.view.step ? `${t.view.step.n} of ${t.view.step.of}` : 'all done'}>
      <div className="nw-r-split"><Pick on={s?.key} onPick={k => go('steps', phone && k === s?.key ? 'none' : k)} pane={phone && <><p className="nw-hint">{small}</p>{items}</>} rows={list.map((x, i) => ({ key: x.key, n: i + 1, state: x.state, label: x.label, small: x.state === 'done' ? 'Done' : x.state === 'now' ? 'You’re here' : 'Later' }))} />
        {!phone && <Card key={s.key} title={s.label} sub={small} className="nw-r-pane">{items}</Card>}</div>
    </Page>
  )
}
function Info() {
  const { me, at, go } = useRecruit(), phone = usePhone(), all = groupsOf(me), picked = all.find(x => x.key === at), g = picked || all.find(x => !x.later && !groupDone(x, me)) || all[0], done = all.filter(x => groupDone(x, me)).length
  const form = <Group key={g.key} g={g} next={nextGroup(g, me)} onNext={() => go('info', nextGroup(g, me).key)} onDone={() => go('today')} />
  return (
    <Page title="My info" n={`${done} of ${all.length} done`}>
      <div className="nw-r-split"><Pick on={phone ? null : g.key} onPick={k => go('info', k)} rows={all.map((x, i) => ({ key: x.key, n: i + 1, state: groupDone(x, me) ? 'done' : 'later', label: x.label, small: groupWord(x, me) }))} />
        {!phone && <Card key={g.key} className="nw-r-pane">{form}</Card>}</div>
      {phone && <Drawer open={!!picked} onClose={() => go('info')} title={g.label}><div className="r46 r46-sheet">{form}</div></Drawer>}
    </Page>
  )
}
function Team() {
  const { me } = useRecruit()
  return (
    <Page title="My team" n={me.team}>
      <div className="nw-two"><Card title="Who’s furthest" sub="Everyone in the course right now"><Board /></Card><div className="nw-side is-flat"><Card title="Your leader"><LeaderCard><p className="r46-q">Call or tap I need help. No question is too small.</p></LeaderCard></Card><Card title="From the team"><News /></Card></div></div>
    </Page>
  )
}
