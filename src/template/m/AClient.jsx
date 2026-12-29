import { useCallback, useMemo, useState } from 'react'
import { MessageCircle, Phone, ShieldCheck, ShieldAlert, Wrench, CalendarCheck, Send, Check, Inbox, ChevronRight } from 'lucide-react'
import { useSampleClients, useSampleActivity, useSampleLeads, useDataSource } from '../data'
import { useCheckSettings, todayFor } from '../checkSettings'
import { clientStatusOf, clientStatus, dueCheck, nextCheck, shortDate, ordinal } from '../../lib/clientCheck.js'
import { stagesOf } from '../../lib/clientStages.js'
import { useAnswer, useLapse, useTeamMessage, noTeam, noTeamLine } from '../clientSaves'
import { targetOf } from '../../lib/deedstoneCall'
import { usd } from '../motion'
import { useApp, SubPage, BottomSheet, CallButton, rise } from './AppKit'
import { AppLinkSheet } from './MClients'
import { AddPhone } from '../SubmitDeal1282'
import { useThreadList } from './AMessages'
import { StageChecklist } from '../Stages911'
import { threadIdFor, sendLocal } from './threadStore'
import { NoteIcon } from './ANotes'
import { last4, clientNow, clientSince, clientTimeline, leadOfClient } from './appModel'
import { paths } from '../paths'
import { OldForClient } from '../OldPolicy1250'
import './p1002.css'

// P972 — one client, as its own screen (it used to be a sheet). A coloured hero with where they stand (Protected /
// Working / Needs attention), the policy, what our team is doing now in one plain line, a timeline of what happened,
// and "Message the team about {name}", which opens that client's chat. Agents don't work clients: the portal's
// client drawer already has Call (through Kinward), so it stays as a small button on the hero, nothing more.
const fullName = c => `${c.client_first_name} ${c.client_last_name}`
const TONE = { working: 'sky', needs_attention: 'apricot', protected: 'sage', closed: 'stone' }
const ICON = { protected: ShieldCheck, working: Wrench, needs_attention: ShieldAlert, closed: ShieldAlert }

export function AClient({ id }) {
  const app = useApp()
  const { data: clients } = useSampleClients()
  const { data: act } = useSampleActivity()
  const { lapse, busy: lapseBusy } = useLapse()
  const { threads } = useThreadList()
  const { data: leads } = useSampleLeads()
  const source = useDataSource()
  const settings = useCheckSettings()
  const today = todayFor(source)
  const { answer, busy } = useAnswer()
  const money = usd(true)
  const [appLink, setAppLink] = useState(false)
  const [lapsing, setLapsing] = useState(false)
  const c = clients.find(x => x.id === id)
  const stagesC = useMemo(() => (c ? stagesOf(c) : null), [c])
  const timeline = useMemo(() => clientTimeline(c, act, stagesC), [c, act, stagesC])
  // P1002: the desktop client drawer's Messages block: this client's chat with the team, and a box to write in.
  const thread = c && threads.find(t => t.client_id === c.id)
  const keep = useCallback(v => sendLocal(threadIdFor(threads, c), v, new Date().toLocaleString('en-US', { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })), [threads, c])
  const box = useTeamMessage(c, thread, keep)
  if (!c) return <SubPage title="Client"><p className="ma-empty">This client isn’t here any more.</p></SubPage>

  const name = fullName(c)
  const st = clientStatusOf(c, today, settings)
  const { label, sub } = clientStatus(st)
  const tone = TONE[st] || 'sage'
  const Icon = ICON[st] || ShieldCheck
  const stages = stagesC
  const from = leadOfClient(c, leads)
  const due = st === 'needs_attention' ? dueCheck(c, today, settings) : null
  const next = st === 'protected' ? nextCheck(c, today, settings) : null
  const closed = st === 'closed'
  const since = clientSince(c, st, stages, due)
  const when = [c.track?.next && !stages.current?.next ? `When: ${c.track.next}` : null, st === 'working' && stages.current ? `Step ${stages.at} of ${stages.of} · ${stages.label}` : null, next?.askOn ? `Next check ${shortDate(next.askOn)}` : null].filter(Boolean).join(' · ')
  // P1126: only what we actually know (entered by the agent or found by the team); nothing guessed, no "Not given" rows.
  const policy = [
    ['Carrier', c.carrier_name],
    ['Type', c.product_name],
    ['Premium', Number(c.monthly_premium) > 0 ? <span className="tp-money" key="p">{money(Number(c.monthly_premium))}<em> a month</em></span> : null],
    ['Draft day', c.draft_day ? `The ${ordinal(Number(c.draft_day))}` : 'Missing'],
    ['Policy', last4(c.policy_number)],
  ].filter(([, v]) => v)
  const chat = () => app.openSub('thread', { t: threadIdFor(threads, c) })
  const msgs = thread?.messages || []
  // Every Working client shows the steps we take (read-only; the team moves them); a closed one says why.
  const onTrack = st === 'working' || (st === 'closed' && !!c.track?.closed)
  const lapseIt = async () => { if (await lapse(c, today)) setLapsing(false) } // P1273: stays up when it didn't save
  // P1273: a client our team doesn't work has no chat with it (the Messages block says so).
  const foot = noTeam(c) ? null : <button type="button" className="ma-btn is-solid is-grow is-tall ma-press" onClick={chat}><MessageCircle size={18} aria-hidden="true" />Message the team about {c.client_first_name}</button>

  return (
    <SubPage bare title={name} foot={foot} className="is-client">
      <div className={`ma-hero is-${tone} ma-rise`}>
        <i className="ma-glow" aria-hidden="true" />
        <div className="ma-hero-top">
          <span className="ma-hero-st"><Icon size={16} aria-hidden="true" />{label}{since ? ` ${since}` : ''}</span>
          {!closed && <CallButton phone={c.client_phone} to={targetOf('client', c)} label={`Call ${c.client_first_name}`} className="ma-round is-sm is-onhero"><Phone size={18} aria-hidden="true" /></CallButton>}
        </div>
        <b className="ma-hero-name">{name}</b>
        <small>{[c.city, c.state].filter(Boolean).join(', ') || 'Client'}{c.submitted ? ` · client since ${c.submitted}` : ''}</small>
        <p className="ma-hero-sub">{sub}</p>
      </div>
      {!closed && !c.client_phone && <AddPhone client={c.id} className="ma-btn is-solid is-tall sd-wide" />}

      {due && (
        <div className="ma-glass ma-pad ma-ask ma-rise" style={rise(1)}>
          <b><CalendarCheck size={18} aria-hidden="true" />Still on the books?</b>
          <small>It drafted {shortDate(due.draft)}. One tap and our team takes it from there.</small>
          <div className="ma-two"><button type="button" className="ma-btn is-solid ma-press" disabled={busy} onClick={() => answer([{ draft: due.draft, clients: [c] }])}><Check size={17} aria-hidden="true" />Yes, still on</button><button type="button" className="ma-btn is-soft ma-press" disabled={busy} onClick={() => answer([{ draft: due.draft, clients: [c], fellOff: [c.id] }])}>No</button></div>
        </div>
      )}

      <OldForClient id={c.id} className="is-app" />

      <p className="ma-cap is-out">What our team is doing</p>
      <div className={`ma-doing is-${tone} ma-rise`} style={rise(2)}>
        <span className="ma-doing-dot" aria-hidden="true" />
        <span className="ma-grow"><b>{clientNow(c, st, stages, next)}</b>{when && <small>{when}</small>}</span>
      </div>

      {onTrack && (
        <>
          <p className="ma-cap is-out">{stages.label} · {stages.closed ? 'Closed' : stages.complete ? 'Done' : `Stage ${stages.at} of ${stages.of}`}</p>
          <div className="ma-glass ma-pad ma-steps1002 ma-rise" style={rise(2)}><StageChecklist c={c} /></div>
        </>
      )}
      {closed && !c.track?.closed && (
        <>
          <p className="ma-cap is-out">Closed</p>
          <div className="ma-glass ma-pad ma-rise" style={rise(2)}><p className="ma-muted">{c.note || 'Gone for good. Nothing more from the team.'}</p></div>
        </>
      )}

      <p className="ma-cap is-out">Policy</p>
      <div className="ma-glass ma-list ma-rise" style={rise(3)}>
        {policy.map(([k, v]) => <div key={k} className="ma-row is-fact"><span className="ma-grow"><small>{k}</small></span><span className="ma-val">{v}</span></div>)}
      </div>

      <p className="ma-cap is-out">Notes</p>
      <div className="ma-glass ma-pad ma-rise" style={rise(3)}><p className={c.notes ? 'ma-notes1002' : 'ma-muted'}>{c.notes || 'None'}</p></div>

      <p className="ma-cap is-out">Timeline</p>
      <div className="ma-glass ma-pad is-tight ma-rise" style={rise(4)}>
        <ol className="ma-ctl">
          {timeline.map(e => (
            <li key={e.id}><NoteIcon kind={e.kind} size={30} /><span className="ma-grow"><b>{e.text}</b>{e.at && <small>{e.at}</small>}</span></li>
          ))}
        </ol>
      </div>

      <p className="ma-cap is-out">Messages · You and the team on this client</p>
      <div className="ma-glass ma-pad ma-rise" style={rise(5)}>
        {msgs.length
          ? <ol className="ma-cmsgs">{msgs.map((m, i) => <li key={m.id || i}><b>{m.from === 'me' ? 'You' : 'Our team'}</b><span>{m.text}</span><small>{m.at}</small></li>)}</ol>
          : <p className="ma-muted">No messages yet.</p>}
        {noTeam(c) ? <p className="ma-muted" data-no-team>{noTeamLine(c)}</p> : <>
          <textarea className="ma-input is-area" aria-label="Message the team" placeholder="Write a message" value={box.text} onChange={e => box.setText(e.target.value)} />
          {box.text.trim() && <button type="button" className="ma-btn is-solid ma-press" disabled={box.busy} onClick={box.submit}>{box.busy ? 'Sending' : 'Send'}</button>}
        </>}
      </div>

      <p className="ma-cap is-out">Where {c.client_first_name} came from</p>
      <div className="ma-glass ma-list ma-rise" style={rise(5)}>
        {from
          ? <button type="button" className="ma-row" onClick={() => app.open(paths.lead(from.id))}><span className="ma-sym is-apricot"><Inbox size={16} aria-hidden="true" /></span><span className="ma-grow"><b>{from.first_name} {from.last_name}, your lead</b><small>{from.created || from.came ? `Came in ${from.created || from.came}` : 'Open the lead'}</small></span><ChevronRight size={18} className="ma-chev" aria-hidden="true" /></button>
          : <div className="ma-row is-fact"><span className="ma-sym is-stone"><Inbox size={16} aria-hidden="true" /></span><span className="ma-grow"><b>{c.added ? 'You added this client' : 'Not from an Ohvara lead'}</b><small>{c.added ? 'From your own book' : 'Submitted by you'}</small></span></div>}
      </div>

      {!closed && (
        <div className="ma-glass ma-list ma-rise" style={rise(6)}>
          <button type="button" className="ma-row" onClick={() => setAppLink(true)}><span className="ma-sym is-sky"><Send size={16} aria-hidden="true" /></span><span className="ma-grow"><b>Send {c.client_first_name} their app link</b><small>Their policy, and changes that go straight to our team</small></span></button>
          {!c.fixing && !due && <button type="button" className="ma-row" onClick={() => setLapsing(true)}><span className="ma-sym is-coral"><ShieldAlert size={16} aria-hidden="true" /></span><span className="ma-grow"><b>Mark lapsed</b><small>Our team calls to get it back on</small></span></button>}
        </div>
      )}

      <AppLinkSheet c={c} open={appLink} onClose={() => setAppLink(false)} />
      <BottomSheet open={lapsing} onClose={() => setLapsing(false)} label="Mark lapsed?">
        <p className="ma-sheet-t">Mark lapsed?</p>
        <p className="ma-sheet-s">{name} moves to Working and our team calls to get it back on.</p>
        <div className="ma-two"><button type="button" className="ma-btn is-soft ma-press" onClick={() => setLapsing(false)}>Cancel</button><button type="button" className="ma-btn is-solid ma-press" disabled={lapseBusy} onClick={lapseIt}><ShieldAlert size={17} aria-hidden="true" />Yes, it lapsed</button></div>
      </BottomSheet>
    </SubPage>
  )
}
