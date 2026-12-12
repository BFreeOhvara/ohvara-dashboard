import { useCallback, useEffect, useRef, useState } from 'react'
import { useLocation } from 'react-router-dom'
import { Users, UserPlus, Headphones, Ear, MessageCircle, PhoneCall, Check, X, Mail, MessageSquare, Voicemail, Smartphone, Play } from 'lucide-react'
import { TEAM as api } from '../hooks/teamReal'
import { talkTime } from '../lib/dialer.js'
import { connectVoice } from '../lib/voiceDevice'
import { BOOK } from '../lib/priceBook'
import { REACT_DEFAULTS } from '../lib/reactivation'
import { priceRows, money, rate, ago, since, shownPhone, COACH, CALL_STATUS } from '../lib/team1120'
import { useMyTeam, useTeamLine as useLine } from './useMyTeam'
import { Chip, Empty, Field, Seg, useNote, Avatar } from './kit'
import { PhoneInput } from './PhoneInput'
import { TeamBilling, JoinAgency } from './Agency1131'
import { useDataSource } from './data'
import './team1120.css'

// P1120 — the Team tier, agent side. Team agents pay team prices (billing_book_for overlays them on the server) and
// their calls go through Ohvara so their Team Leader can Listen, Whisper or Join. The Team Leader (Nate) is an agent
// with a team: everything an agent has, plus this Team page (invite, requests, stats, live calls). No billing,
// settings or clients of the team's agents here, on purpose. Real data only: in sample mode these render nothing.
const PUBLIC = {
  delivered_cents: REACT_DEFAULTS.deliveredCents, leads_monthly_cents: BOOK.tiers[0].monthly_cents,
  setup_fee_cents: BOOK.setup.fee_cents, servicing_cents: BOOK.servicing_only_cents,
}

function PriceTable({ prices }) {
  const rows = priceRows(prices, PUBLIC)
  return (
    <table className="tm-prices">
      <thead><tr><th scope="col">Product</th><th scope="col">Team</th><th scope="col">Public</th></tr></thead>
      <tbody>{rows.map(r => <tr key={r.key}><th scope="row">{r.label}</th><td className="tp-money">{r.team}</td><td className="tp-money tm-pub">{r.pub}</td></tr>)}</tbody>
    </table>
  )
}

// Billing and Settings: "Join the team" for a public agent; "Team prices" for a team agent.
export function TeamCard() {
  const { data: t, refresh } = useMyTeam()
  const note = useNote()
  const [busy, setBusy] = useState(false)
  if (!t) return null
  const run = async (fn, ok) => {
    setBusy(true)
    try { await fn(); await refresh(); note(ok) } catch (e) { note(e.message) }
    setBusy(false)
  }
  // P1131: agencies have their own cards (StartTeamCard for the owner, TeamPaysCard for his agents).
  if (t.team?.kind === 'agency') return null
  if (t.team) {
    return (
      <section className="tm-card" aria-labelledby="tm-card-h">
        <div className="tm-card-h"><Users size={18} aria-hidden="true" /><b id="tm-card-h" className="tp-grow">You’re on {t.team.name}</b><Chip tone="green">Team prices</Chip></div>
        <p className="tp-sub">Team prices apply from your next bill. Your calls go through your own Kinward number, so {t.team.leader} can coach you live.</p>
        <PriceTable prices={t.prices} />
      </section>
    )
  }
  if (t.leader || t.own_agency) return null
  const team = t.teams?.[0]
  // P1131: a request to someone's agency, or no team of ours to join: just the agency finder (and the request).
  if (!team || (t.request && t.request.team_id !== team.id)) {
    return (
      <section className="tm-card" aria-labelledby="tm-card-h">
        <div className="tm-card-h"><Users size={18} aria-hidden="true" /><b id="tm-card-h" className="tp-grow">Join a team</b>{t.request && <Chip tone="warn">Request sent</Chip>}</div>
        {t.request
          ? <><p className="tp-sub">Your request to join {t.request.team || 'the team'} is with its owner.</p><div className="tm-row"><button type="button" className="tp-btn ov-ghost" disabled={busy} onClick={() => run(api.cancelRequest, 'Request cancelled')}>Cancel request</button></div></>
          : <JoinAgency />}
      </section>
    )
  }
  return (
    <section className="tm-card" aria-labelledby="tm-card-h">
      <div className="tm-card-h"><Users size={18} aria-hidden="true" /><b id="tm-card-h" className="tp-grow">Join the team</b>{t.request && <Chip tone="warn">Request sent</Chip>}</div>
      <p className="tp-sub">Agents on {team.name} pay team prices and get live coaching from {team.leader} on their calls. {team.leader} approves each request.</p>
      <PriceTable prices={t.prices} />
      <div className="tm-row">
        {t.request
          ? <button type="button" className="tp-btn ov-ghost" disabled={busy} onClick={() => run(api.cancelRequest, 'Request cancelled')}>Cancel request</button>
          : <button type="button" className="tp-primary fx-accent" disabled={busy} onClick={() => run(() => api.requestJoin(team.id), `Request sent to ${team.leader}`)}><UserPlus size={16} aria-hidden="true" />Join the team</button>}
      </div>
      {!t.request && <JoinAgency />}
    </section>
  )
}

// Settings → Hours and calls (team agents): their own Kinward number, where missed calls go.
export function KinwardLineCard() {
  const { data: t } = useMyTeam()
  const { line, refresh } = useLine(!!t?.team)
  const note = useNote()
  const asked = useRef(false)
  // A team agent with a confirmed phone and no number yet gets one (team-numbers buys and registers it).
  useEffect(() => {
    if (!line?.team || line.number || !line.cell || asked.current) return
    asked.current = true
    api.ensureNumber().then(refresh).catch(() => { /* admin sees it on the Teams page */ })
  }, [line, refresh])
  if (!t?.team || !line) return null
  const setMissed = async to => {
    try { await api.missedTo(to); await refresh(); note(to === 'servicing' ? 'Missed calls go to the servicing team' : 'Missed calls go to voicemail') } catch (e) { note(e.message) }
  }
  return (
    <section className="ds-phone" aria-labelledby="tm-line-h">
      <div className="ds-phone-h">
        <div className="tp-grow">
          <b id="tm-line-h">Your Kinward number</b>
          <p className="tp-sub">Your calls go out from it, and clients can call or text it back. It rings your phone; texts land in Messages.</p>
        </div>
        {line.number ? <Chip tone="green">Yours</Chip> : <Chip tone="warn">{line.cell ? 'Setting up' : 'Add your cell in Profile first'}</Chip>}
      </div>
      {line.number && <div className="ds-phone-row"><PhoneCall size={16} aria-hidden="true" /><span className="ds-phone-n">{shownPhone(line.number)}</span></div>}
      {line.number && (
        <Field label="When you can’t answer">
          <Seg label="When you can’t answer" value={line.missed_to} onChange={setMissed}
            options={[{ key: 'voicemail', label: 'Voicemail' }, ...(line.servicing ? [{ key: 'servicing', label: 'Servicing team' }] : [])]} />
        </Field>
      )}
      {!line.routing_on && <p className="ds-hint">Team calling is paused right now, so Call works the usual way.</p>}
    </section>
  )
}

// Messages (team agents): texts and voicemails left on their Kinward number.
export function KinwardInbox() {
  const { data: t } = useMyTeam()
  const { line, refresh } = useLine(!!t?.team)
  const note = useNote()
  const [audio, setAudio] = useState({})
  const unread = line?.texts?.filter(x => !x.read).length || 0
  useEffect(() => {
    if (unread) api.textsRead().catch(() => {})
  }, [unread])
  if (!t?.team || !line?.number) return null
  const items = [...(line.texts || []).map(x => ({ ...x, kind: 'text' })), ...(line.voicemails || []).map(v => ({ ...v, id: v.call_id, kind: 'vm' }))]
    .sort((a, b) => Date.parse(b.at) - Date.parse(a.at))
  const play = async id => {
    try { const r = await api.voicemail(id); setAudio(a => ({ ...a, [id]: r.audio })) } catch (e) { note(e.message) }
  }
  return (
    <section className="ov-card tm-inbox" aria-labelledby="tm-inbox-h">
      <div className="tm-card-h"><MessageSquare size={18} aria-hidden="true" /><b id="tm-inbox-h" className="tp-grow">Your Kinward number</b>
        <span className="tp-money tm-mono">{shownPhone(line.number)}</span>
        <button type="button" className="tp-btn ov-ghost sm" onClick={refresh}>Refresh</button></div>
      {items.length === 0 && <Empty title="Nothing yet" sub="Texts and voicemails clients leave on your Kinward number show here." />}
      <ul className="tp-list tm-list">{items.slice(0, 40).map(x => (
        <li key={`${x.kind}${x.id}`} className="fx-mrow">
          {x.kind === 'vm' ? <Voicemail size={16} aria-hidden="true" /> : <MessageCircle size={16} aria-hidden="true" />}
          <span className="tp-grow"><b>{x.name || shownPhone(x.from)} · {ago(x.at)}</b>
            {x.kind === 'text' ? <small>{x.body}</small> : <small>Voicemail{x.secs ? `, ${x.secs} s` : ''}</small>}
            {audio[x.id] && <audio controls autoPlay src={audio[x.id]} className="tm-audio" />}</span>
          {x.kind === 'vm' && !audio[x.id] && <button type="button" className="fx-pillbtn" onClick={() => play(x.id)}><Play size={13} aria-hidden="true" />Play</button>}
        </li>
      ))}</ul>
    </section>
  )
}

// ── The Team Leader's page ────────────────────────────────────────────────────────────────────────────────────
export default function TeamPage() {
  const { data: t, loading } = useMyTeam()
  const loc = useLocation()
  const real = useDataSource() === 'real'
  const [tab, setTab] = useState(new URLSearchParams(loc.search).get('tab') || 'stats')
  if (loading) return <div className="tp-page fx-page"><p className="tp-sub">Loading…</p></div>
  // P1131: sample mode shows the agency owner's team billing (the other tabs are real data only); an owner whose team
  // is off (not paid yet, ended, paused) sees only that, with his tools locked.
  if (!real || (!t?.leader && t?.own_agency)) {
    return (
      <div className="tp-page fx-page tm-page">
        <section className="fx-tile fx-panel" aria-label="Your team">
          <header className="fx-form-h"><h2>{t?.own_agency?.name || 'Your team'}</h2><p>{real ? 'Your team tools are locked while your team is off.' : 'Team billing. Agents, live calls, requests and invites show on a real account.'}</p></header>
          <TeamBilling />
        </section>
      </div>
    )
  }
  if (!t?.leader) {
    return <div className="tp-page fx-page"><section className="fx-tile fx-panel"><Empty title="Team leaders only" sub="This page is for the person who runs a team." /></section></div>
  }
  const agency = t.team?.kind === 'agency'
  const opts = [{ key: 'stats', label: 'Agents' }, { key: 'live', label: 'Live calls' }, { key: 'requests', label: 'Requests' }, { key: 'invite', label: 'Invite' }]
  if (agency) opts.push({ key: 'billing', label: 'Billing' })
  return (
    <div className="tp-page fx-page tm-page">
      <section className="fx-tile fx-panel" aria-label="Your team">
        <header className="fx-form-h"><h2>{t.team?.name || 'Your team'}</h2><p>{agency ? 'Invite agents, approve requests, coach live calls, and pay for things for your team.' : 'Invite agents, approve requests, see how each one is doing, and coach live calls.'}</p></header>
        <Seg label="Team" value={tab} onChange={setTab} options={opts} />
        {tab === 'stats' && <Stats />}
        {tab === 'live' && <LiveCalls />}
        {tab === 'requests' && <Requests />}
        {tab === 'invite' && <Invite agency={agency} />}
        {tab === 'billing' && agency && <TeamBilling />}
      </section>
    </div>
  )
}

function Stats() {
  const [days, setDays] = useState('30')
  const [rows, setRows] = useState(null)
  useEffect(() => {
    let alive = true
    api.stats(Number(days)).then(r => { if (alive) setRows(r) }).catch(() => { if (alive) setRows([]) })
    return () => { alive = false }
  }, [days])
  return (
    <>
      <Seg label="Period" value={days} onChange={setDays} options={[{ key: '7', label: '7 days' }, { key: '30', label: '30 days' }, { key: '90', label: '90 days' }]} />
      {rows == null ? <p className="tp-sub">Loading…</p> : rows.length === 0 ? <Empty title="No agents yet" sub="Invite your first agent from the Invite tab." /> : (
        <div className="tm-scroll">
          <table className="tm-stats">
            <thead><tr><th scope="col">Agent</th><th scope="col">Appointments</th><th scope="col">Live transfers</th><th scope="col">Show rate</th><th scope="col">Sales</th><th scope="col">Spend</th><th scope="col">Dials</th><th scope="col">Connects</th><th scope="col">Talk time</th><th scope="col">Dialer sold</th><th scope="col">Last active</th></tr></thead>
            <tbody>{rows.map(r => (
              <tr key={r.agent_id}>
                <th scope="row"><span className="tm-who"><Avatar name={r.name} />{r.name}{r.leader && <Chip tone="blue">You</Chip>}</span></th>
                <td className="tm-mono">{r.appointments}</td><td className="tm-mono">{r.transfers}</td><td className="tm-mono">{rate(r.show_rate)}</td>
                <td className="tm-mono">{r.sales}</td><td className="tp-money">{money(r.spend_cents, true)}</td>
                {/* P1130: the Dialer's numbers for the period */}
                <td className="tm-mono">{r.dialer?.dials ?? 0}</td><td className="tm-mono">{r.dialer?.connects ?? 0}</td>
                <td className="tm-mono">{talkTime(r.dialer?.talk_secs)}</td><td className="tm-mono">{r.dialer?.sold ?? 0}</td><td>{ago(r.last_active)}</td>
              </tr>
            ))}</tbody>
          </table>
        </div>
      )}
    </>
  )
}

// Live calls: no notifications, on purpose. The leader opens this list and drops in.
function LiveCalls() {
  const note = useNote()
  const [calls, setCalls] = useState(null)
  const [on, setOn] = useState(null)   // { id, mode, dev, sid }
  const [, tick] = useState(0)
  useEffect(() => {
    let alive = true
    let t = null
    const read = async () => {
      try { const r = await api.live(); if (alive) setCalls(r) } catch { if (alive) setCalls([]) }
      if (alive) t = setTimeout(read, 4000)
    }
    read()
    const clock = setInterval(() => tick(n => n + 1), 1000)
    return () => { alive = false; clearTimeout(t); clearInterval(clock) }
  }, [])
  useEffect(() => () => { on?.dev?.destroy() }, [on])

  const leave = () => { on?.dev?.hangUp(); on?.dev?.destroy(); setOn(null) }
  const drop = async (c, mode) => {
    if (on?.id === c.id && on.sid) {
      try { await api.coach(c.id, mode, on.sid); setOn({ ...on, mode }) } catch (e) { note(e.message) }
      return
    }
    if (on) leave()
    try {
      const dev = await connectVoice({ teamCallId: c.id, mode, onEnd: () => setOn(o => (o?.id === c.id ? null : o)), onError: () => note('The call dropped.') })
      setOn({ id: c.id, mode, dev, sid: null })
      // The leg's CallSid arrives once Twilio has the call; Whisper and Join switch through it.
      const wait = setInterval(() => { const sid = dev.sid?.(); if (sid) { clearInterval(wait); setOn(o => (o?.id === c.id ? { ...o, sid } : o)) } }, 300)
      setTimeout(() => clearInterval(wait), 15000)
    } catch (e) { note(e.message) }
  }
  if (calls == null) return <p className="tp-sub">Loading…</p>
  return (
    <>
      <p className="tp-sub tm-hint"><Headphones size={14} aria-hidden="true" /> Listen: nobody hears you. Whisper: only your agent hears you. Join: both hear you. Calls show here while they ring and while they’re live.</p>
      {calls.length === 0 && <Empty title="No live calls" sub="When one of your agents is on a call, it shows here." />}
      <ul className="tp-list tm-list">{calls.map(c => (
        <li key={c.id} className={`fx-mrow${on?.id === c.id ? ' is-on' : ''}`}>
          <Avatar name={c.agent} />
          <span className="tp-grow"><b>{c.agent} with {c.client}</b><small>{c.direction === 'in' ? 'Client called in' : c.direction === 'dialer' ? 'Dialer call' : 'Agent called out'} · <span className="tm-mono">{since(c.since)}</span></small></span>
          <Chip tone={c.status === 'live' ? 'green' : 'warn'}>{CALL_STATUS[c.status] || 'Ringing'}</Chip>
          <span className="tm-coach" role="group" aria-label={`Coach ${c.agent}`}>
            {COACH.map(m => (
              <button key={m.key} type="button" title={m.sub} className={`fx-pillbtn${on?.id === c.id && on.mode === m.key ? ' is-on' : ''}`}
                disabled={c.status !== 'live' && m.key !== 'listen'} onClick={() => drop(c, m.key)}>
                {m.key === 'listen' ? <Ear size={13} aria-hidden="true" /> : m.key === 'whisper' ? <MessageCircle size={13} aria-hidden="true" /> : <PhoneCall size={13} aria-hidden="true" />}{m.label}
              </button>
            ))}
            {on?.id === c.id && <button type="button" className="fx-pillbtn" onClick={leave}><X size={13} aria-hidden="true" />Leave</button>}
          </span>
        </li>
      ))}</ul>
    </>
  )
}

function Requests() {
  const note = useNote()
  const [rows, setRows] = useState(null)
  const load = useCallback(() => api.requests().then(setRows).catch(() => setRows([])), [])
  useEffect(() => { load() }, [load])
  const decide = async (r, ok) => {
    try { await api.decide(r.id, ok); note(ok ? `${r.name} is on your team` : 'Request declined'); load() } catch (e) { note(e.message) }
  }
  if (rows == null) return <p className="tp-sub">Loading…</p>
  if (rows.length === 0) return <Empty title="No requests" sub="Agents who tap Join the team show here for your yes." />
  return (
    <ul className="tp-list tm-list">{rows.map(r => (
      <li key={r.id} className="fx-mrow"><Avatar name={r.name} />
        <span className="tp-grow"><b>{r.name}</b><small>{r.email} · {ago(r.at)}</small></span>
        <button type="button" className="fx-pillbtn" onClick={() => decide(r, true)}><Check size={13} aria-hidden="true" />Approve</button>
        <button type="button" className="fx-pillbtn" onClick={() => decide(r, false)}><X size={13} aria-hidden="true" />Decline</button>
      </li>
    ))}</ul>
  )
}

// Invite by email or text. The invite goes out from Ohvara and only works for that email or phone: no link to copy.
function Invite({ agency = false }) {
  const note = useNote()
  const [channel, setChannel] = useState('email')
  const [to, setTo] = useState('')
  const [busy, setBusy] = useState(false)
  const send = async () => {
    const dest = channel === 'sms' ? `+1${to.replace(/\D/g, '').slice(-10)}` : to.trim()
    setBusy(true)
    try { await api.invite(channel, dest); setTo(''); note(channel === 'sms' ? 'Invite texted' : 'Invite emailed') } catch (e) { note(e.message) }
    setBusy(false)
  }
  const ok = channel === 'sms' ? to.replace(/\D/g, '').length === 10 : /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to.trim())
  return (
    <div className="tm-invite">
      <p className="tp-sub">The invite comes from Ohvara and only works for the email or phone you enter. They join your team at {agency ? 'agency' : 'team'} prices, even while public sign-up is closed.</p>
      <Seg label="Send by" value={channel} onChange={k => { setChannel(k); setTo('') }}
        options={[{ key: 'email', label: 'Email', icon: Mail }, { key: 'sms', label: 'Text', icon: Smartphone }]} />
      <div className="tm-row">
        {channel === 'email'
          ? <input className="tp-input" type="email" aria-label="Their email" placeholder="name@email.com" value={to} onChange={e => setTo(e.target.value)} />
          : <PhoneInput value={to} onChange={d => setTo(d)} aria-label="Their mobile number" />}
        <button type="button" className="tp-primary fx-accent" disabled={!ok || busy} onClick={send}><UserPlus size={16} aria-hidden="true" />Send invite</button>
      </div>
    </div>
  )
}
