import { useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { Mail, MessageSquare, Phone, Search, UserPlus } from 'lucide-react'
import { Drawer, useNote } from '../kit'
import { Select } from '../Select'
import { LeaderCallAsks } from '../LeaderLink1225'
import { RecruitCallDrawer } from '../RecruitCall1211'
import { LogoWait } from '../../components/shared/Loader'
import { PageError } from '../../components/shared/PageError'
import { ago } from '../../lib/team1120'
import { PATHS, PICK_STAGES, accountFacts, canInvite, canLetIn, filterApps, logWords, pathWord, phoneShown, sourceKey, sourceOf, sourceOptions, stageWord, yearsWord } from '../../lib/recruit1210.js'
import { callWhen } from '../../lib/recruitCall1211.js'
import { Av, Dot, Tag } from './bits'
import { Btn, Card } from './ui'
import { MY } from './useApps'

// P1296 — Recruiting: how many wait on a leader, have a call booked, are on their way and joined (tap one for only them), then everybody who applied,
// one line each, whoever waits on a leader first. What you can do about somebody is on them (?who=), and what they need next is the white button.
const SHOW = [['open', 'Still open'], ['done', 'Joined'], ['no', 'Not a fit'], ['all', 'Everybody']]
const DO = { accept: 'Take the call', request: 'Ask for the call', answer: 'Answer', outcome: 'How did it go?' }
const GROUPS = [['needs', 'Waiting on a leader', 'yellow'], ['call', 'Call booked', 'blue'], ['going', 'On their way', 'purple'], ['done', 'Joined', 'green'], ['no', 'Not a fit', 'gray']]
const COLOR = Object.fromEntries(GROUPS.map(g => [g[0], g[2]])), fits = (a, show) => show === 'all' || (show === 'open' ? ['needs', 'call', 'going'].includes(a.group) : a.group === show)

export default function Recruits({ t, apps, ll, calls, portal, app }) {
  const rec = t.rec, note = useNote(), go = useNavigate(), loc = useLocation(), [q, setQ] = useState(''), [f, setF] = useState({ stage: 'open', path: 'all', source: 'all', who: 'all' }), [busy, setBusy] = useState(false), [rc, setRc] = useState(null)
  const d = rec.data, set = p => setF(x => ({ ...x, ...p })), find = q.trim().toLowerCase(), who = apps.find(a => a.id === app) || null
  if (!d) return <Card>{rec.error ? <PageError part onRetry={rec.reload} /> : <LogoWait h={260} onRetry={rec.reload} />}</Card>
  const list = filterApps(apps, { stage: 'all', path: f.path, source: f.source, mine: f.who === 'me' ? d.me : null }).filter(a => find || fits(a, f.stage)).filter(a => !find || `${a.name} ${a.email} ${a.phone} ${phoneShown(a.phone)}`.toLowerCase().includes(find))
  const at = id => { const s = new URLSearchParams(loc.search); if (id) s.set('who', id); else s.delete('who'); go(`/team?${s}`, { replace: !id }) }
  const run = async (fn, done) => { setBusy(true); try { await fn(); note(`${done}. Sample only`); await rec.reload() } catch (e) { note.bad(e.message || 'That didn’t work. Try again.') } setBusy(false) }
  return <>
    {ll?.link?.asks?.length > 0 && <div className="nw-asks"><LeaderCallAsks ll={ll} real={false} onDone={() => Promise.all([rec.reload(), calls?.reload?.()])} /></div>}
    <div className="nw-stats is-4" role="group" aria-label="Where everybody who applied is">{GROUPS.slice(0, 4).map(([k, title, color]) => { const n = apps.filter(a => a.group === k).length, asks = k === 'needs' ? ll?.link?.asks?.length || 0 : 0; return <button key={k} type="button" className={`nl-fill nl-${color} nw-st is-half`} aria-pressed={f.stage === k} onClick={() => set({ stage: f.stage === k ? 'open' : k })} data-apps-at={k}><span className="nw-st-l">{title}</span><span className="nw-fig">{n + asks}</span><span className="nw-mini">{asks ? `${asks} with a call to cancel` : k === 'needs' ? (n ? 'answer them first' : 'nobody waits') : k === 'call' ? 'a leader has the call' : k === 'going' ? 'nothing to do now' : 'on the team'}</span></button> })}</div>
    <Card className="nw-people is-apps" aria-label="Everyone who applied">
      <div className="nw-filter">
        <label className="fx-find nw-find"><Search size={16} aria-hidden="true" /><input type="search" aria-label="Find an applicant" placeholder="Find an applicant" autoComplete="off" spellCheck={false} value={q} onChange={e => setQ(e.target.value)} /></label>
        <Select className="nw-sel" label="Show" value={f.stage} search={false} onChange={stage => set({ stage })} options={[...SHOW, ...GROUPS.slice(0, 3)].map(([value, label]) => ({ value, label }))} />
        <Select className="nw-sel" label="Licensed or not" value={f.path} search={false} onChange={path => set({ path })} options={[{ value: 'all', label: 'Licensed or not' }, ...PATHS.map(([value, label]) => ({ value, label }))]} />
        <Select className="nw-sel" label="Came from" value={f.source} search={false} onChange={source => set({ source })} options={[{ value: 'all', label: 'From anywhere' }, ...sourceOptions(apps).map(k => ({ value: k, label: k === 'website' ? 'The website' : ADS[k] || k }))]} />
        <Select className="nw-sel" label="Who has them" value={f.who} search={false} onChange={w => set({ who: w })} options={[{ value: 'all', label: 'Every leader' }, { value: 'me', label: 'Mine' }]} />
      </div>
      {GROUPS.map(([k, title, color]) => {
        const l = list.filter(a => a.group === k)
        return l.length > 0 && <section key={k} className="nw-group" aria-label={title} data-app-group={k}><h3 className="nw-kick"><Dot color={color} />{title}<b>{l.length}</b></h3><ul className="nw-rows">{l.map(a => <App key={a.id} a={a} onOpen={() => at(a.id)} onAct={() => setRc(a.call.id)} />)}</ul></section>
      })}
      {!list.length && <div className="nw-none"><b>{apps.length ? 'Nobody matches' : 'No applications yet'}</b><p>{apps.length ? 'Try another name or show everybody.' : 'When somebody applies, they show here and every Team Leader gets a ping.'}</p></div>}
    </Card>
    <One key={who?.id || 'none'} a={who} me={d.me} leaders={d.leaders || []} busy={busy} run={run} api={t.api} portal={portal} onClose={() => at(null)} onCall={id => setRc(id)} />
    {calls && <RecruitCallDrawer id={rc} rc={calls} onClose={() => { setRc(null); rec.reload() }} />}
  </>
}
const ADS = { fb: 'FB', ig: 'Instagram', tt: 'TikTok' }
const cameFrom = a => ADS[sourceKey(a)] || sourceOf(a).replace(/^Website .*/, 'The website')

function App({ a, onOpen, onAct }) {
  return (
    <li className="nw-row nw-app" data-app={a.id} data-stage={a.stage}>
      <button type="button" className="nw-cover tp-bare" aria-label={`Open ${a.name}. ${a.line}`} onClick={onOpen} />
      <Av name={a.name} color={COLOR[a.group]} />
      <span className="nw-row-t"><b>{a.name}<Tag color={COLOR[a.group]}>{stageWord(a.stage)}</Tag></b><small>{[pathWord(a.path, a.licensed), a.state, ago(a.at)].filter(Boolean).join(' · ')}</small></span>
      <span className="nw-why">{a.line}</span>
      <span className="nw-row-e">{MY.includes(a.act) && <Btn onClick={onAct}>{DO[a.act]}</Btn>}</span>
    </li>
  )
}

function One({ a, me, leaders, busy, run, api, portal, onClose, onCall }) {
  const [text, setText] = useState('')
  if (!a) return null
  const tel = String(a.phone || '').replace(/[^\d+]/g, ''), save = (p, done) => run(() => api.recruitUpdate(a.id, p), done), doCall = DO[a.act]
  const invite = canLetIn(a) ? ['Let them in', () => run(() => api.recruitOffer(a.id), `${a.first} can join now. They say yes in Billing`)]
    : canInvite(a) ? (portal && a.path === 'getting_licensed' ? ['Send their portal', () => run(async () => { const r = await portal.send(await portal.ofApp(a.id), a.email); if (r.sent === false) throw new Error('The email didn’t go out. Try again in a minute.') }, `Their portal is on its way to ${a.email}`)]
      : ['Invite to the team', () => run(() => api.recruitInvite(a.id), `Invite emailed to ${a.first}`)]) : null
  const words = String(a.note || '').split('\n').filter(l => !/^Team builder:/i.test(l)).join(' ').trim()
  const facts = [['Phone', phoneShown(a.phone)], ['Email', a.email], ['Experience', yearsWord(a.years)], ['Came from', cameFrom(a)], ...accountFacts(a).map(x => ['On file', x])].filter(([, v]) => v)
  const main = invite ? 'invite' : doCall && a.act !== 'request' ? 'call' : 'phone'
  return (
    <Drawer open onClose={onClose} title={a.name} sub={[pathWord(a.path, a.licensed), a.state, `applied ${ago(a.at).toLowerCase()}`].filter(Boolean).join(' · ')}>
      <div className="nw-one" data-app-open={a.id}>
        <div className="nw-reach">
          <a className={`${main === 'phone' ? 'tp-primary fx-accent' : 'tp-btn ov-ghost'} nw-b`} href={`tel:${tel}`}><Phone size={16} aria-hidden="true" />Call</a>
          <a className="tp-btn ov-ghost nw-b" href={`sms:${tel}`}><MessageSquare size={16} aria-hidden="true" />Text</a>
          <a className="tp-btn ov-ghost nw-b" href={`mailto:${a.email}`}><Mail size={16} aria-hidden="true" />Email</a>
        </div>
        {(a.call || invite) && <div className="nw-next"><div className="tp-grow"><b>{invite ? a.line : `Call ${callWhen(a.call.at)}`}</b><p>{invite ? 'They get an email with a link to join.' : a.line.split(' · ').slice(-1)[0]}</p></div>
          {invite ? <Btn blue icon={UserPlus} disabled={busy} onClick={invite[1]} data-invite-app>{invite[0]}</Btn> : <Btn blue={main === 'call'} onClick={() => onCall(a.call.id)}>{doCall || 'Open the call'}</Btn>}</div>}
        {words && <p className="nw-said">“{words}”</p>}
        <div className="nw-pair">
          <label className="tp-field"><span>Where they are</span><Select label={`Where ${a.name} is`} value={a.stage} disabled={busy} onChange={s => s && s !== a.stage && save({ stage: s }, `${a.first} is ${stageWord(s)}`)} options={PICK_STAGES.map(([value, label]) => ({ value, label }))} /></label>
          <label className="tp-field"><span>Who has them</span><Select label={`Who has ${a.name}`} value={a.assigned_to || ''} disabled={busy} onChange={id => id !== (a.assigned_to || '') && save(id ? { assign: id } : { unassign: true }, id ? `${leaders.find(l => l.id === id)?.name || 'They'} has ${a.first}` : `Nobody has ${a.first}`)}
            options={[{ value: '', label: 'Nobody yet' }, ...leaders.map(l => ({ value: l.id, label: l.id === me ? `${l.name} (you)` : l.name }))]} /></label>
        </div>
        <dl className="fx-facts">{facts.map(([k, v], i) => <div key={i}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
        <form className="nw-inline" onSubmit={e => { e.preventDefault(); if (text.trim()) save({ note: text.trim() }, 'Note saved').then(() => setText('')) }}>
          <input className="tp-input" aria-label={`Add a note about ${a.name}`} placeholder="Add a note" value={text} maxLength={1000} onChange={e => setText(e.target.value)} /><button type="submit" className="tp-btn ov-ghost nw-b" disabled={!text.trim() || busy}>Save</button>
        </form>
        {a.log?.length > 0 && <ol className="nw-story">{a.log.map((g, i) => <li key={i}><span className="tp-grow">{logWords(g)}</span><small>{g.by ? `${g.by} · ` : ''}{ago(g.at)}</small></li>)}</ol>}
      </div>
    </Drawer>
  )
}
