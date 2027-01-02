import { useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { CalendarX, Mail, MessageSquare, Phone, Search, UserPlus } from 'lucide-react'
import { Drawer, useNote } from '../kit'
import { Select } from '../Select'
import { LeaderCallAsks } from '../LeaderLink1225'
import { RecruitCallDrawer } from '../RecruitCall1211'
import { LogoWait } from '../../components/shared/Loader'
import { PageError } from '../../components/shared/PageError'
import { ago } from '../../lib/team1120'
import { PATHS, PICK_STAGES, accountFacts, canInvite, canLetIn, filterApps, logWords, pathWord, phoneShown, sourceKey, sourceOf, sourceOptions, stageWord, yearsWord } from '../../lib/recruit1210.js'
import { callWhen } from '../../lib/recruitCall1211.js'
import { Av, Tag } from './bits'
import { Opens } from './people'
import { Btn, Card, Pick } from './ui'
import { MY } from './useApps'

// P1302 — Recruiting, the same way as Agents: the numbers on top are the tabs (who needs a leader, who has a call booked, who's on their way, who joined), and
// the blue one is the one list below (?show=). What you can do about somebody is on them (?who=), and what they need next is the button on their line. A call to
// cancel or keep is a row in Need you. Not a fit is under Joined.
const WORDS = { needs: ['These need you', 'Answer them first'], call: ['Call booked', 'A leader has the call'], going: ['On their way', 'Nothing to do now'], done: ['Joined', 'On the team'], no: ['Not a fit', null] }
const DO = { accept: 'Take the call', request: 'Ask for the call', answer: 'Answer', outcome: 'How did it go?' }
const GROUPS = [['needs', 'Need you', 'red'], ['call', 'Call booked', 'blue'], ['going', 'On their way', 'blue'], ['done', 'Joined', 'green'], ['no', 'Not a fit', 'gray']]
const COLOR = Object.fromEntries(GROUPS.map(g => [g[0], g[2]]))

export default function Recruits({ t, apps, ll, calls, portal, app }) {
  const rec = t.rec, note = useNote(), go = useNavigate(), loc = useLocation(), [q, setQ] = useState(''), [f, setF] = useState({ path: 'all', source: 'all', who: 'all' }), [busy, setBusy] = useState(false), [rc, setRc] = useState(null)
  const d = rec.data, set = p => setF(x => ({ ...x, ...p })), find = q.trim().toLowerCase(), who = apps.find(a => a.id === app) || null
  if (!d) return <Card>{rec.error ? <PageError part onRetry={rec.reload} /> : <LogoWait h={260} onRetry={rec.reload} />}</Card>
  const asks = ll?.link?.asks || [], count = k => apps.filter(a => a.group === k).length + (k === 'needs' ? asks.length : 0), asked = new URLSearchParams(loc.search).get('show'), tab = WORDS[asked] ? asked : count('needs') ? 'needs' : count('call') ? 'call' : count('going') ? 'going' : 'done'
  const to = k => { const s = new URLSearchParams(loc.search); s.delete('who'); s.set('show', k); return `/team?${s}` }
  const list = filterApps(apps, { stage: 'all', path: f.path, source: f.source, mine: f.who === 'me' ? d.me : null }).filter(a => find || a.group === tab).filter(a => !find || `${a.name} ${a.email} ${a.phone} ${phoneShown(a.phone)}`.toLowerCase().includes(find))
  const at = id => { const s = new URLSearchParams(loc.search); if (id) s.set('who', id); else s.delete('who'); go(`/team?${s}`, { replace: !id }) }
  const run = async (fn, done) => { setBusy(true); try { await fn(); note(`${done}. Sample only`); await rec.reload() } catch (e) { note.bad(e.message || 'That didn’t work. Try again.') } setBusy(false) }
  return <>
    <div className="nw-stats is-4" role="group" aria-label="Where everybody who applied is" data-pieces="">{GROUPS.slice(0, 4).map(([k, title, color]) => { const n = count(k); return <Pick key={k} color={color} title={title} fig={n} small={k === 'needs' ? (asks.length ? `${asks.length} with a call to cancel` : n ? 'Answer them first' : 'Nobody waits') : n ? WORDS[k][1] : 'Nobody right now'} on={!find && (tab === k || (k === 'done' && tab === 'no'))} to={to(k)} data-apps-at={k} /> })}</div>
    <Card className="nw-people is-apps" title={find ? `${list.length || 'Nobody'} ${list.length > 1 ? 'match' : 'matches'}` : WORDS[tab][0]} sub={find ? null : WORDS[tab][1]} data-apps={find ? 'find' : tab}
      aside={<div className="nw-filter">
        <Select className="nw-sel" label="Licensed or not" value={f.path} search={false} onChange={path => set({ path })} options={[{ value: 'all', label: 'Licensed or not' }, ...PATHS.map(([value, label]) => ({ value, label }))]} />
        <Select className="nw-sel" label="Came from" value={f.source} search={false} onChange={source => set({ source })} options={[{ value: 'all', label: 'From anywhere' }, ...sourceOptions(apps).map(k => ({ value: k, label: k === 'website' ? 'The website' : ADS[k] || k }))]} />
        <Select className="nw-sel" label="Who has them" value={f.who} search={false} onChange={w => set({ who: w })} options={[{ value: 'all', label: 'Every leader' }, { value: 'me', label: 'Mine' }]} />
        <label className="fx-find nw-find"><Search size={16} aria-hidden="true" /><input type="search" aria-label="Find an applicant" placeholder="Find an applicant" autoComplete="off" spellCheck={false} value={q} onChange={e => setQ(e.target.value)} /></label>
      </div>}>
      {!find && ['done', 'no'].includes(tab) && count('no') > 0 && <nav className="nw-parts nw-tabs" aria-label="Show only">{['done', 'no'].map(k => <button key={k} type="button" className={`nw-tabi${tab === k ? ' is-on' : ''}`} aria-pressed={tab === k} onClick={() => go(to(k), { replace: true })} data-part={k}>{WORDS[k][0]}<small>{count(k)}</small></button>)}</nav>}
      <ul className="nw-rows">
        {!find && tab === 'needs' && <LeaderCallAsks ll={ll} real={false} onDone={() => Promise.all([rec.reload(), calls?.reload?.()])} Line={AskLine} />}
        {list.map((a, i) => <App key={a.id} a={a} blue={!find && tab === 'needs' && !asks.length && i === list.findIndex(x => MY.includes(x.act))} onOpen={() => at(a.id)} onAct={() => setRc(a.call.id)} />)}
      </ul>
      {!list.length && !(tab === 'needs' && asks.length && !find) && <div className="nw-none"><b>{find ? 'Nobody matches' : apps.length ? 'Nobody here' : 'No applications yet'}</b><p>{find ? 'Try another name.' : apps.length ? 'Tap another number on top.' : 'When somebody applies, they show here and every Team Leader gets a ping.'}</p></div>}
    </Card>
    <One key={who?.id || 'none'} a={who} me={d.me} leaders={d.leaders || []} busy={busy} run={run} api={t.api} portal={portal} onClose={() => at(null)} onCall={id => setRc(id)} />
    {calls && <RecruitCallDrawer id={rc} rc={calls} onClose={() => { setRc(null); rec.reload() }} />}
  </>
}
const ADS = { fb: 'FB', ig: 'Instagram', tt: 'TikTok' }
const cameFrom = a => ADS[sourceKey(a)] || sourceOf(a).replace(/^Website .*/, 'The website')

// They joined with the leader's link and still have a call booked: cancel it or keep it, under the row.
const AskLine = ({ a, n, when, busy, yes, no }) => <Opens icon={CalendarX} tone="yellow" title={`${a.name} signed up with your link`} line={`They still have a call booked ${when}`} go="Cancel or keep" blue={n === 0} start={n === 0} data-call-ask={a.id}><div className="nw-do"><Btn blue disabled={busy} onClick={yes}>Cancel the call</Btn><Btn disabled={busy} onClick={no}>Keep it</Btn></div></Opens>

function App({ a, blue = false, onOpen, onAct }) {
  return (
    <li className="nw-row nw-app" data-app={a.id} data-stage={a.stage}>
      <button type="button" className="nw-cover tp-bare" aria-label={`Open ${a.name}. ${a.line}`} onClick={onOpen} />
      <Av name={a.name} color={COLOR[a.group]} />
      <span className="nw-row-t"><b>{a.name}<Tag color={COLOR[a.group]}>{stageWord(a.stage)}</Tag></b><small>{[pathWord(a.path, a.licensed), a.state, ago(a.at)].filter(Boolean).join(' · ')}</small></span>
      <span className="nw-why">{a.line}</span>
      <span className="nw-row-e">{MY.includes(a.act) && <Btn blue={blue} onClick={onAct}>{DO[a.act]}</Btn>}</span>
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
      <div className="nw-apl" data-app-open={a.id}>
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
