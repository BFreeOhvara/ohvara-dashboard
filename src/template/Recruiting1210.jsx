import { useState } from 'react'
import { Phone, MessageSquare, Mail, UserPlus, Check, StickyNote, History, Megaphone, MapPin, CalendarClock, Settings2, IdCard } from 'lucide-react'
import { PageError } from '../components/shared/PageError'
import { LogoWait } from '../components/shared/Loader'
import { Chip, Empty, Avatar, useNote, PillTabs } from './kit'
import { Select } from './Select'
import { ago } from '../lib/team1120'
import { STAGES, PICK_STAGES, PATHS, stageWord, stageTone, pathWord, yearsWord, sourceOf, sourceOptions, phoneShown, filterApps, stageCounts, canInvite, canLetIn, accountFacts, logWords } from '../lib/recruit1210.js'
import './team1210.css'
import { LeaderCallAsks } from './LeaderLink1225'
import { RecruitCallDrawer, RecruitHoursDrawer } from './RecruitCall1211'
import { callForApp, needsTime, ownerLine, nextAction, callWhen } from '../lib/recruitCall1211.js'

// P1210 (Brayden, Dec 18) — the Recruiting tab on the Team page, for every Team Leader of our house team.
// Everyone who applies on saintimperialgroup.com (licensed, getting licensed, I lead a team) lands here; every leader
// is told (bell + phone + Discord #leaders-chat). Each card: who, how to reach them, where they came from (the ad),
// the stage (New → Contacted → Interview → Contracting → Joined / Not a fit), who's handling it, notes and history.
// Joined → one tap emails them the invite onto the team.

const FILTER_STAGES = [['open', 'Open'], ...STAGES.filter(([k]) => k !== 'not_fit'), ['not_fit', 'Not a fit'], ['all', 'All']]

// P1211: `calls` (useRecruitCalls) adds each applicant's booked call (open it to Accept / Request), "Needs a time" for
// those who didn't book, and the leader's recruiting hours.
// P1285: an admin reads and works the same list, but takes no recruit call (P1211), so nothing is ever "theirs".
export default function Recruiting({ api, rec, real, phone = false, calls = null, ll = null, portal = null, admin = false }) {
  const note = useNote()
  const [stage, setStage] = useState('open')
  const [path, setPath] = useState('all')
  const [source, setSource] = useState('all')
  const [who, setWho] = useState('all')
  const [busy, setBusy] = useState('')
  const [rcOpen, setRcOpen] = useState(null)
  const [hours, setHours] = useState(false)
  const d = rec.data
  if (!d) return <section className="fx-tile t59-sec" data-tab="recruit">{rec.error ? <PageError part onRetry={rec.reload} /> : <LogoWait h={260} onRetry={rec.reload} />}</section>
  const apps = d.apps || []
  const counts = stageCounts(apps)
  const shown = filterApps(apps, { stage, path, source, mine: who === 'me' ? d.me : null })
  const leaders = (d.leaders || []).map(l => ({ value: l.id, label: l.id === d.me ? `${l.name} (you)` : l.name }))

  const run = async (tag, fn, done) => {
    setBusy(tag)
    try { await fn(); note(`${done}${real ? '' : '. Sample only'}`); await rec.reload() } catch (e) { note.bad(e.message || 'That didn’t work. Try again.') }
    setBusy('')
  }

  return (
    <section className="fx-tile t59-sec t1210" aria-labelledby="t1210-h" data-tab="recruit">
      <header className="fx-tile-h"><span className="tp-grow"><h2 id="t1210-h">Recruiting</h2>
        <p>Everyone who applied on saintimperialgroup.com or from their Ohvara account. Every Team Leader sees the same list and gets a ping for each new one. {admin ? 'People who use a leader’s own link ping only that leader.' : 'People who use your own link ping only you.'}</p></span>
        {calls?.data?.leader && <span className="rc11-head"><button type="button" className="fx-pillbtn" data-rc-hours onClick={() => setHours(true)}><Settings2 size={14} aria-hidden="true" />Your call hours</button></span>}</header>
      {ll && <LeaderCallAsks ll={ll} real={real} onDone={() => Promise.all([rec.reload(), calls?.reload?.()])} />}

      <PillTabs label="Stage" className="fx-ptabs t1210-stages" itemClass="fx-ptab" value={stage} onChange={setStage}
        items={FILTER_STAGES.map(([key, label]) => ({ key, label, ...(counts[key] ? { count: counts[key] } : null) }))} />
      <div className="t1210-filters">
        <Select className="t1210-f" label="Path" value={path} onChange={setPath}
          options={[{ value: 'all', label: 'All paths' }, ...PATHS.map(([value, label]) => ({ value, label }))]} />
        <Select className="t1210-f" label="Source" value={source} onChange={setSource}
          options={[{ value: 'all', label: 'All sources' }, ...sourceOptions(apps).map(k => ({ value: k, label: k === 'website' ? 'Website (direct)' : k }))]} />
        {!admin && <Select className="t1210-f" label="Handling" value={who} onChange={setWho}
          options={[{ value: 'all', label: 'Anyone handling' }, { value: 'me', label: 'Mine' }]} />}
      </div>

      {apps.length === 0 ? <Empty title="No applications yet" sub="When someone applies on saintimperialgroup.com or from their Ohvara account, they show up here, and every Team Leader gets a ping." />
        : shown.length === 0 ? <Empty title="Nobody here" sub="No application matches these filters." />
          : <ul className="t1210-list">{shown.map(a => (
            <RecruitCard key={a.id} a={a} me={d.me} leaders={leaders} busy={busy} phone={phone} calls={calls} onCall={setRcOpen}
              onStage={s => run(`s:${a.id}`, () => api.recruitUpdate(a.id, { stage: s }), `${a.first} is ${stageWord(s)}`)}
              onAssign={id => run(`a:${a.id}`, () => api.recruitUpdate(a.id, id ? { assign: id } : { unassign: true }),
                id ? `${(d.leaders || []).find(l => l.id === id)?.name || 'They'}${id === d.me ? ' (you)' : ''} handling ${a.first}` : `Nobody handling ${a.first}`)}
              onNote={t => run(`n:${a.id}`, () => api.recruitUpdate(a.id, { note: t }), 'Note saved')}
              onPortal={portal && a.path === 'getting_licensed' ? () => run(`i:${a.id}`, async () => { const r = await portal.send(await portal.ofApp(a.id), a.email); if (r.sent === false) throw new Error('The email didn’t go out. Open their page on Agents to try again.') }, `${a.first}’s portal is sent. If they don’t see it, have them check Promotions or spam`) : null}
              onLetIn={() => run(`i:${a.id}`, () => api.recruitOffer(a.id), `${a.first} can join now. They say yes in Billing`)}
              onInvite={() => run(`i:${a.id}`, () => api.recruitInvite(a.id), `Invite emailed to ${a.first}`)} />
          ))}</ul>}
      {calls && <RecruitCallDrawer id={rcOpen} rc={calls} onClose={() => { setRcOpen(null); rec.reload() }} />}
      {calls?.data?.leader && <RecruitHoursDrawer open={hours} onClose={() => setHours(false)} rc={calls} />}
    </section>
  )
}

function RecruitCard({ a, me, leaders, busy, onStage, onAssign, onNote, onInvite, onLetIn, onPortal, calls, onCall }) {
  const [text, setText] = useState('')
  const tel = String(a.phone || '').replace(/[^\d+]/g, '')
  const src = sourceOf(a), facts = accountFacts(a)
  const years = yearsWord(a.years)
  const lines = String(a.note || '').split('\n').filter(l => !/^Team builder:/i.test(l)).join(' ').trim()
  const call = calls ? callForApp(calls.data?.calls, a.id) : null
  const cme = calls?.data?.me
  const act = call ? nextAction(call, cme, calls.now) : 'none'
  return (
    <li className={`t1210-card is-${a.stage}`} data-app={a.id} data-stage={a.stage}>
      <div className="t1210-top">
        <Avatar name={a.name} />
        <span className="tp-grow t1210-who">
          <b>{a.name}</b>
          <small><MapPin size={11} aria-hidden="true" />{a.state}{years ? ` · ${years}` : ''} · {ago(a.at)}</small>
        </span>
        <span className="t1210-chips"><Chip tone={stageTone(a.stage)}>{stageWord(a.stage)}</Chip>{calls && needsTime(a, call) && <Chip tone="warn">Needs a time</Chip>}<Chip tone={a.path === 'team' ? 'teal' : 'mute'}>{pathWord(a.path, a.licensed)}</Chip></span>
      </div>

      <div className="t1210-reach">
        <a className="fx-pillbtn" href={`tel:${tel}`} aria-label={`Call ${a.first} at ${phoneShown(a.phone)}`}><Phone size={13} aria-hidden="true" /><span className="tm-mono">{phoneShown(a.phone)}</span></a>
        <a className="fx-pillbtn" href={`sms:${tel}`} aria-label={`Text ${a.first}`}><MessageSquare size={13} aria-hidden="true" />Text</a>
        <a className="fx-pillbtn t1210-mail" href={`mailto:${a.email}`} aria-label={`Email ${a.first} at ${a.email}`}><Mail size={13} aria-hidden="true" /><span>{a.email}</span></a>
      </div>

      {call && (
        <div className="rc11-line" data-rc-line={call.id}>
          <button type="button" className="rc11-open" onClick={() => onCall(call.id)} aria-label={`Open the recruitment call with ${a.name}`}>
            <CalendarClock size={14} aria-hidden="true" /><b>Call {callWhen(call.at)}</b><span>· {ownerLine(call, cme)}</span></button>
          {calls.data?.leader && act === 'accept' && <button type="button" className="fx-pillbtn" onClick={() => onCall(call.id)}>Accept</button>}
          {calls.data?.leader && act === 'request' && <button type="button" className="fx-pillbtn" onClick={() => onCall(call.id)}>Request it</button>}
          {calls.data?.leader && (act === 'answer' || act === 'outcome') && <button type="button" className="fx-pillbtn" onClick={() => onCall(call.id)}>{act === 'answer' ? 'Answer' : 'How did it go?'}</button>}
          {!calls.data?.leader && !call.owner_id && <Chip tone="warn">Unclaimed</Chip>}
        </div>
      )}
      <p className="t1210-src" data-source={a.utm?.source || 'website'}><Megaphone size={12} aria-hidden="true" />{src}{a.utm?.content ? ` · ${a.utm.content}` : ''}{a.utm?.landing ? ` · landed on ${a.utm.landing}` : ''}</p>
      {facts.length > 0 && <p className="t1210-src" data-account-facts><IdCard size={12} aria-hidden="true" />{facts.join(' · ')}</p>}
      {lines ? <p className="t1210-note">“{lines}”</p> : null}

      <div className="t1210-work">
        <Select className="t1210-stage" label={`Stage for ${a.name}`} value={a.stage} disabled={busy === `s:${a.id}`} onChange={s => s && s !== a.stage && onStage(s)}
          options={PICK_STAGES.map(([value, label]) => ({ value, label }))} />
        <Select className="t1210-assign" label={`Who's handling ${a.name}`} value={a.assigned_to || ''} placeholder="Nobody handling" disabled={busy === `a:${a.id}`}
          onChange={id => id !== (a.assigned_to || '') && onAssign(id || null)}
          options={[{ value: '', label: 'Nobody handling' }, ...leaders]} />
        {canInvite(a) && onPortal && (
          <button type="button" className="tp-primary fx-accent t1210-invite" disabled={busy === `i:${a.id}`} onClick={onPortal} data-send-portal>
            <Mail size={15} aria-hidden="true" />Send their portal</button>
        )}
        {canInvite(a) && !onPortal && (
          <button type="button" className="tp-primary fx-accent t1210-invite" disabled={busy === `i:${a.id}`} onClick={onInvite} data-invite-app>
            <UserPlus size={15} aria-hidden="true" />Invite to the team</button>
        )}
        {canLetIn(a) && (
          <button type="button" className="tp-primary fx-accent t1210-invite" disabled={busy === `i:${a.id}`} onClick={onLetIn} data-let-in>
            <UserPlus size={15} aria-hidden="true" />Let them in</button>
        )}
        {a.on_team && <Chip tone="green">On the team</Chip>}
        {a.offered && <Chip tone="green"><Check size={11} aria-hidden="true" /> Let in · waiting for their yes</Chip>}
        {a.invited && <Chip tone="green"><Check size={11} aria-hidden="true" /> Invite sent</Chip>}
      </div>
      {a.assigned_to === me && <p className="t1210-mine">You’re handling this one.</p>}

      <form className="t1210-addnote" onSubmit={e => { e.preventDefault(); if (text.trim()) { onNote(text.trim()); setText('') } }}>
        <StickyNote size={14} aria-hidden="true" />
        <input className="tp-input" aria-label={`Add a note about ${a.name}`} placeholder="Add a note (call notes, next step…)" value={text} maxLength={1000} onChange={e => setText(e.target.value)} />
        <button type="submit" className="fx-pillbtn" disabled={!text.trim() || busy === `n:${a.id}`}>Save</button>
      </form>

      {a.log?.length > 0 && (
        <details className="t1210-log">
          <summary><History size={12} aria-hidden="true" />History <span className="tm-mono">{a.log.length}</span></summary>
          <ol>{a.log.map((g, i) => (
            <li key={i} data-kind={g.kind}><span className="tp-grow">{logWords(g)}</span><small>{g.by ? `${g.by} · ` : ''}{ago(g.at)}</small></li>
          ))}</ol>
        </details>
      )}
    </li>
  )
}
