import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { PageError } from '../components/shared/PageError'
import { LogoWait } from '../components/shared/Loader'
import { Phone, MessageSquare, Mail, MapPin, Megaphone, UserCheck, Hand, Check, X, ClipboardCheck, Clock, Users } from 'lucide-react'
import { Drawer, Chip, useNote } from './kit'
import { HoursEditor } from './Hours'
import { paths } from './paths'
import { pathWord, yearsWord, sourceOf, phoneShown } from '../lib/recruit1210.js'
import { callState, ownerLine, nextAction, asksToMe, OUTCOMES, outcomeWord, hasStarted, callWhen } from '../lib/recruitCall1211.js'
import { InterviewQuestions } from './Interview1242'
import './recruit1211.css'

// P1211 (Brayden, Dec 18) — a recruitment call from saintimperialgroup.com, opened from the Calendar (desktop or
// phone), a bell alert (/agent/calendar?recruit=<id>) or a Recruiting card. Every Team Leader sees the same call:
// nobody has it → Accept; someone else has it → Request to take it (they Accept or Deny); it's yours → any asks to
// answer, and after it starts "How did it go?" (Next step / No show / Not a fit).

export function RecruitCallDrawer({ id, rc, tz, onClose }) {
  const note = useNote()
  const [busy, setBusy] = useState('')
  const d = rc?.data
  const me = d?.me
  const c = id ? (d?.calls || []).find(x => x.id === id) || null : null
  const act = c ? nextAction(c, me, rc.now) : 'none'
  const a = c?.app || {}
  const tel = String(a.phone || '').replace(/[^\d+]/g, '')
  const run = async (tag, fn, done, close = false) => {
    setBusy(tag)
    try { await fn(); note(`${done}${rc.real ? '' : '. Sample only'}`); await rc.reload(); if (close) onClose() } catch (e) { note.bad(e.message || 'That didn’t work. Try again.'); await rc.reload() }
    setBusy('')
  }
  const leader = d?.leader !== false
  const footer = !c ? <button type="button" className="tp-btn ov-ghost" onClick={onClose}>Close</button> : <>
    {leader && act === 'accept' && <button type="button" className="tp-primary fx-accent" data-rc-accept disabled={!!busy} onClick={() => run('accept', () => rc.api.recruitClaim(c.id), `${a.first}’s call is yours`)}><UserCheck size={15} aria-hidden="true" />Accept</button>}
    {leader && act === 'request' && <button type="button" className="tp-primary fx-accent" data-rc-request disabled={!!busy} onClick={() => run('ask', () => rc.api.recruitAsk(c.id), `Asked ${String(c.owner_name || '').split(' ')[0]} for it`)}><Hand size={15} aria-hidden="true" />Request to take it</button>}
    <button type="button" className="tp-btn ov-ghost" onClick={onClose}>Close</button>
  </>
  return (
    <Drawer open={!!id} onClose={onClose} title={c ? a.name : 'Recruitment call'}
      sub={c ? `${callWhen(c.at, tz)} your time · ${c.minutes || 15} min` : ''} footer={footer}>
      {!c && (d ? <p className="tp-sub" data-rc-gone>This call was canceled or moved. It’s on Recruiting.</p>
        : rc?.error ? <PageError part onRetry={rc.reload} /> : id && <LogoWait onRetry={rc?.reload} />)}
      {c && <div className="rc11" data-rc={c.id} data-rc-state={callState(c, me)}>
        <p className="rc11-chips"><Chip tone="violet">Recruitment call</Chip><Chip tone={a.path === 'team' ? 'teal' : 'mute'}>{pathWord(a.path, a.licensed)}</Chip>
          <span className="rc11-place"><MapPin size={12} aria-hidden="true" />{a.state}{yearsWord(a.years) ? ` · ${yearsWord(a.years)}` : ''}</span></p>

        <div className={`rc11-owner is-${callState(c, me)}`} data-rc-owner>
          <Users size={16} aria-hidden="true" />
          <span className="tp-grow"><b>{ownerLine(c, me)}</b>
            <small>{callState(c, me) === 'open' ? 'Every Team Leader sees this call. The first to accept it gets it.'
              : callState(c, me) === 'mine' ? 'You’re calling them. Other leaders see it’s yours.'
                : act === 'asked' ? `You asked ${String(c.owner_name || '').split(' ')[0]} for it. Waiting for them.` : 'Want it? Ask them to hand it over.'}</small></span>
          {c.outcome && <Chip tone="green">{outcomeWord(c.outcome)}</Chip>}
        </div>

        {asksToMe(c, me).map(q => (
          <div key={q.id} className="rc11-ask" data-rc-ask={q.id}>
            <span className="tp-grow"><b>{q.from_name} wants to take this call</b><small>Accept hands it over. Deny keeps it yours.</small></span>
            <button type="button" className="tp-primary fx-accent" disabled={!!busy} onClick={() => run(`y:${q.id}`, () => rc.api.recruitAnswer(q.id, true), `${String(q.from_name).split(' ')[0]} has the call now`)}><Check size={14} aria-hidden="true" />Accept</button>
            <button type="button" className="tp-btn ov-ghost" disabled={!!busy} onClick={() => run(`n:${q.id}`, () => rc.api.recruitAnswer(q.id, false), 'You kept the call')}><X size={14} aria-hidden="true" />Deny</button>
          </div>
        ))}

        {act === 'outcome' && (
          <div className="rc11-how" data-rc-how>
            <p><ClipboardCheck size={16} aria-hidden="true" /><b>How did it go?</b></p>
            <div className="rc11-how-b">{OUTCOMES.map(([k, l]) => (
              <button key={k} type="button" className="fx-pillbtn" data-outcome={k} disabled={!!busy}
                onClick={() => run(`o:${k}`, () => rc.api.recruitOutcome(c.id, k), k === 'next' ? `${a.first} moved to Interview` : k === 'no_show' ? `${a.first} is back to Needs a time` : `${a.first} marked Not a fit`, true)}>{l}</button>
            ))}</div>
          </div>
        )}
        {!hasStarted(c, rc.now) && callState(c, me) === 'mine' && <p className="rc11-soon"><Clock size={13} aria-hidden="true" />We remind you 15 minutes before.</p>}

        <div className="rc11-reach">
          <a className="fx-pillbtn" href={`tel:${tel}`} aria-label={`Call ${a.first} at ${phoneShown(a.phone)}`}><Phone size={13} aria-hidden="true" /><span className="tm-mono">{phoneShown(a.phone)}</span></a>
          <a className="fx-pillbtn" href={`sms:${tel}`} aria-label={`Text ${a.first}`}><MessageSquare size={13} aria-hidden="true" />Text</a>
          <a className="fx-pillbtn rc11-mail" href={`mailto:${a.email}`} aria-label={`Email ${a.first}`}><Mail size={13} aria-hidden="true" /><span>{a.email}</span></a>
        </div>
        <p className="rc11-src"><Megaphone size={12} aria-hidden="true" />{sourceOf(a)}</p>
        {a.note ? <p className="rc11-note">“{String(a.note).split('\n').filter(l => !/^Team builder:/i.test(l)).join(' ').trim()}”</p> : null}
        {/* P1242: the team's interview questions (sample until its migration is live) */}
        {leader && a.id && <InterviewQuestions key={a.id} real={rc.real} app={a} readOnly={callState(c, me) === 'theirs'} owner={String(c.owner_name || '').split(' ')[0]} />}
        <Link className="rc11-more" to={`${paths.team()}?tab=recruiting`} onClick={onClose}>Notes and history on Recruiting</Link>
      </div>}
    </Drawer>
  )
}

// Each leader's recruiting hours: when applicants can book a call with the team (at least one leader free).
export function RecruitHoursDrawer({ open, onClose, rc, tz: viewerTz }) {
  const note = useNote()
  const [h, setH] = useState(null)
  const [again, setAgain] = useState(0)
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    if (!open || !rc?.api) return
    let live = true
    rc.api.recruitHours().then(x => { if (live) setH(x) }, e => { if (live) setH({ error: e.message }) })
    return () => { live = false }
  }, [open, rc?.api, again])
  const tz = h?.tz || viewerTz || 'America/Chicago'
  const save = async () => {
    setBusy(true)
    try { await rc.api.recruitHoursSave(h.week, tz); note(`Recruiting hours saved${rc.real ? '' : '. Sample only'}`); onClose() } catch (e) { note.bad(e.message || 'That didn’t save. Try again.') }
    setBusy(false)
  }
  return (
    <Drawer open={open} onClose={onClose} title="Your recruiting hours" sub="Applicants can book a 15-minute call when at least one Team Leader is free"
      footer={<><button type="button" className="tp-primary fx-accent" disabled={!h?.week || busy} onClick={save}>Save hours</button><button type="button" className="tp-btn ov-ghost" onClick={onClose}>Cancel</button></>}>
      {!h ? open && <LogoWait h={260} onRetry={() => setAgain(n => n + 1)} /> : h.error ? <p className="tp-sub">{h.error}</p>
        : <HoursEditor week={h.week} onChange={w => setH({ ...h, week: w })} tz={tz} label="Your recruiting hours"
            note={`Calls are 15 minutes, booked at least 2 hours ahead and up to 2 weeks out. Never more calls at once than leaders free.${h.saved ? '' : ' Until you save, it’s Monday to Saturday, 9 AM to 7 PM.'}`} />}
    </Drawer>
  )
}
