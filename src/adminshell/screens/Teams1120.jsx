import { useCallback, useEffect, useState } from 'react'
import { RotateCcw, Crown, UserMinus, Check, X } from 'lucide-react'
import { TEAM as api } from '../../hooks/teamReal'
import { money, perMin, shownPhone, rate, answerRate, REG_LAYERS, regTone, regWord, ago } from '../../lib/team1120'
import { useAdmSource } from '../data'
import { Avatar, Chip, Drawer, Empty, Field, Switch, useNote } from '../../template/kit'
import { MAIN_NAME } from '../split1145'
import { Select } from '../../template/Select'
import { Applications } from '../../template/Team1120'
import { SAMPLE_TEAM_API } from '../../template/useTeamPage'
import Recruiting from '../../template/Recruiting1210'
import { useRecruits } from '../../template/useRecruits1210'
import { useRecruitCallsWith, SAMPLE_RECRUIT_API } from '../../template/recruitCalls1211'
import WaTeam from '../../template/WaTeam1210'
import '../../template/team1120.css'

// P1120 — admin Agent teams: who leads a team, who is on one (team prices switch automatically from the next bill),
// team prices and the servicing client cap (off by default), team call routing on/off, and each team agent's
// Kinward number: answer rate, minutes, VA minutes, client count and its Twilio registration (SHAKEN/STIR, Voice
// Integrity, CNAM "KINWARD PROTECT", Branded Calling once approved). Real data only.
const PRICE_FIELDS = [
  ['leads_monthly_cents', 'Fresh leads, a month'],
  ['setup_fee_cents', 'Setup fee (0 = waived)'], ['servicing_cents', 'Servicing, a month'], ['servicing_step_cents', 'Servicing, each extra 100 clients (only with a cap)'],
]

// P1155: agents asking to join our team. The Team Leader sees them on his Team page; any admin can approve or decline
// them here too (approve = on the team, team prices from the next bill). Real data only; nothing shows with none open.
export function JoinRequests() {
  const src = useAdmSource()
  const note = useNote()
  const [rows, setRows] = useState(null)
  const [apps, setApps] = useState(0) // P1164: open Saint Imperial page applications
  const [busy, setBusy] = useState(false)
  const load = useCallback(() => api.adminRequests().then(setRows, () => setRows([])), [])
  useEffect(() => {
    if (src !== 'real') return undefined
    let alive = true
    api.adminRequests().then(r => { if (alive) setRows(r) }, () => { if (alive) setRows([]) })
    api.applications().then(r => { if (alive) setApps(r?.length || 0) }, () => {})
    return () => { alive = false }
  }, [src])
  if (src !== 'real' || (!rows?.length && !apps)) return null
  const decide = async (r, ok) => {
    setBusy(true)
    try { await api.adminDecide(r.id, ok); note(ok ? `${r.name} is on ${r.team}` : `${r.name}'s request declined`) } catch (e) { note(e.message) }
    await load()
    setBusy(false)
  }
  return (
    <section className="fx-tile adm-group adm-joinreq" aria-labelledby="adm-joinreq-h" data-join-requests>
      <header className="fx-tile-h"><span className="tp-grow"><h2 id="adm-joinreq-h">Join requests</h2><p>Agents and applicants asking to join our team</p></span><Chip tone="warn">{(rows?.length || 0) + apps}</Chip></header>
      <ul className="tp-list">{(rows || []).map(r => (
        <li key={r.id} className="fx-mrow">
          <span className="tp-grow"><b>{r.name}</b><small>{r.email} · asked to join {r.team} · {ago(r.at)}</small></span>
          <button type="button" className="tp-primary sm fx-accent" disabled={busy} onClick={() => decide(r, true)}><Check size={15} aria-hidden="true" />Approve</button>
          <button type="button" className="tp-btn ov-ghost sm" disabled={busy} onClick={() => decide(r, false)}><X size={15} aria-hidden="true" />Decline</button>
        </li>
      ))}</ul>
      <Applications api={api} admin onDecided={() => api.applications().then(r => setApps(r?.length || 0), () => {})} />
    </section>
  )
}

// P1210: Brayden sees what our Team Leaders see: the WhatsApp team (everyone posting deals, account or not, and who
// still needs a name) and Recruiting (applications from saintimperialgroup.com, stages, who's handling it).
// P1211: the admin sees the calls (and which are unclaimed) but doesn't take them: leaders decide.
const ADMIN_SAMPLE_CALLS = { ...SAMPLE_RECRUIT_API, async recruitCalls() { return { ...(await SAMPLE_RECRUIT_API.recruitCalls()), me: 'admin', admin: true, leader: false } } }
export function OurTeamTracking() {
  const real = useAdmSource() === 'real'
  const tapi = real ? api : SAMPLE_TEAM_API
  const rec = useRecruits(tapi, true)
  const rcalls = useRecruitCallsWith(real ? api : ADMIN_SAMPLE_CALLS, real, true) // P1211: calls + Unclaimed warnings
  return <>
    <WaTeam api={tapi} real={real} />
    <details className="fx-tile adm-tools-d" data-admin-recruiting>
      <summary>Recruiting{rec.badge ? ` · ${rec.badge} new` : ''}</summary>
      <Recruiting api={tapi} rec={rec} real={real} calls={rcalls} />
    </details>
  </>
}

export function AgentTeams() {
  const src = useAdmSource()
  const note = useNote()
  const [d, setD] = useState(null)
  const [draft, setDraft] = useState(null)
  const [add, setAdd] = useState({ leader: '', member: '', team: '' })
  const [busy, setBusy] = useState(false)
  const [ask, setAsk] = useState(null) // P1156: the agent about to become our Team Leader (confirm first)
  const took = useCallback(r => {
    setD(r)
    const s = r.settings
    setDraft({ ...Object.fromEntries(PRICE_FIELDS.map(([k]) => [k, String((s[k] ?? 0) / 100)])), cap: s.servicing_cap_clients == null ? '' : String(s.servicing_cap_clients) })
  }, [])
  const load = useCallback(() => api.admin().then(took, e => setD({ error: e.message })), [took])
  useEffect(() => {
    if (src !== 'real') return undefined
    let alive = true
    api.admin().then(r => { if (alive) took(r) }, e => { if (alive) setD({ error: e.message }) })
    return () => { alive = false }
  }, [src, took])
  const run = async (fn, ok) => {
    setBusy(true)
    try { await fn(); await load(); note(ok) } catch (e) { note(e.message) }
    setBusy(false)
  }
  if (src !== 'real') return <Empty title="Real data only" sub="Agent teams show on the real admin side." />
  if (!d) return <p className="tp-sub">Loading…</p>
  if (d.error) return <Empty title="Not set up yet" sub="Agent teams start once migration 298 is applied." />
  const s = d.settings
  const nameOf = id => d.agents.find(a => a.id === id)?.name || 'Agent'
  const onTeam = new Set(d.members.map(m => m.agent_id))
  // P1156: no team of ours on yet → the first Team Leader makes Saint Imperial (our team prices, no team fee).
  const ours = d.teams.some(t => t.active)
  const makeLeader = id => (ours
    ? run(() => api.setLeader(id, true), `${nameOf(id)} is a Team Leader`)
    : run(() => api.setLeader(id, true, MAIN_NAME), `${nameOf(id)} is ${MAIN_NAME}'s Team Leader`).then(() => setAsk(null)))
  const free = d.agents.filter(a => !onTeam.has(a.id))
  const saveSettings = patch => run(() => api.saveSettings(patch), 'Saved')
  const savePrices = () => {
    const p = {}
    for (const [k] of PRICE_FIELDS) {
      const v = Number(draft[k])
      if (!(v >= 0 && v <= 10000)) { note('Prices are $0 to $10,000.'); return }
      p[k] = Math.round(v * 100)
    }
    const cap = draft.cap.trim()
    if (cap && !(Number(cap) >= 1 && Number.isInteger(Number(cap)))) { note('The cap is a whole number of clients, or blank for none.'); return }
    p.servicing_cap_clients = cap ? Number(cap) : ''
    saveSettings(p)
  }

  return (
    <>
      <header className="fx-form-h"><h2>Agent teams</h2><p>Team agents pay team prices from their next bill, and their calls go through their own Kinward number so the Team Leader can coach live.</p></header>

      <div className="tm-row">
        <span className="tp-grow"><b>Team call routing</b><small className="tp-sub"> Off: team agents’ Call works the usual way, nothing is coachable.</small></span>
        <Switch on={!!s.call_routing_on} label="Team call routing" onChange={v => saveSettings({ call_routing_on: v })} />
      </div>
      <div className="tm-row">
        <span className="tp-grow"><b>Numbers added automatically</b><small className="tp-sub"> Each team agent gets their own number once their phone is confirmed.</small></span>
        <Switch on={!!s.auto_numbers} label="Numbers added automatically" onChange={v => saveSettings({ auto_numbers: v })} />
      </div>
      <p className="tp-sub">What it costs Ohvara: <b className="tm-mono">{perMin(d.cost.per_min)}</b> a team-call minute, <b className="tm-mono">{perMin(d.cost.coach_per_min)}</b> a minute more while the leader listens in, <b className="tm-mono">{money(Math.round(d.cost.number_month * 100), true)}</b> a month per number (Twilio US rates).</p>

      <h3 className="tm-h3">Team prices</h3>
      <div className="tm-grid">
        {PRICE_FIELDS.map(([k, label]) => (
          <Field key={k} label={label}><input className="tp-input tm-mono" inputMode="decimal" value={draft[k]} onChange={e => setDraft({ ...draft, [k]: e.target.value })} /></Field>
        ))}
        <Field label="Servicing client cap" hint="Blank = no cap (the default)."><input className="tp-input tm-mono" inputMode="numeric" value={draft.cap} onChange={e => setDraft({ ...draft, cap: e.target.value })} /></Field>
      </div>
      <div className="tm-row"><button type="button" className="tp-primary fx-accent" disabled={busy} onClick={savePrices}>Save prices</button></div>

      <h3 className="tm-h3">Teams</h3>
      {d.teams.length === 0 && <Empty title="No teams yet" sub="Make an agent a Team Leader to start one." />}
      <ul className="tp-list tm-list">{d.teams.map(t => (
        <li key={t.id} className="fx-mrow"><Avatar name={t.leader} />
          <span className="tp-grow"><b>{t.name}</b><small>Led by {t.leader} · {d.members.filter(m => m.team_id === t.id).length} agents{t.pending ? ` · ${t.pending} waiting` : ''}</small></span>
          {!t.active && <Chip tone="warn">Off</Chip>}
          {t.active && <button type="button" className="fx-pillbtn" disabled={busy} onClick={() => run(() => api.setLeader(t.leader_id, false), `${t.leader} is no longer a Team Leader`)}><UserMinus size={13} aria-hidden="true" />Remove leader</button>}
        </li>
      ))}</ul>
      <div className="tm-row" data-make-leader={ours ? 'sub' : 'ours'}>
        <Select label={ours ? 'Make a Team Leader' : 'Our Team Leader'} placeholder="Pick an agent" value={add.leader} onChange={v => setAdd({ ...add, leader: v })} options={d.agents.map(a => ({ value: a.id, label: a.name }))} />
        <button type="button" className="tp-btn ov-ghost" disabled={!add.leader || busy} onClick={() => (ours ? makeLeader(add.leader) : setAsk(add.leader))}><Crown size={15} aria-hidden="true" />{ours ? 'Make Team Leader' : 'Make our Team Leader'}</button>
      </div>
      {ours ? <p className="tp-sub">Every agent is listed, paid or not. A second Team Leader starts a sub-team inside {MAIN_NAME}.</p>
        : <p className="tp-sub">Every agent is listed, paid or not. Our Team Leader runs {MAIN_NAME}: invites agents, sees how they do, and can pay for things for them. No team fee.</p>}
      <Drawer open={!!ask} center onClose={() => setAsk(null)} title={`Make ${ask ? nameOf(ask) : ''} our Team Leader?`} sub={`Starts ${MAIN_NAME}`}
        footer={<><button type="button" className="tp-primary fx-accent" disabled={busy} onClick={() => makeLeader(ask)}><Crown size={15} aria-hidden="true" />Make our Team Leader</button><button type="button" className="tp-btn ov-ghost" onClick={() => setAsk(null)}>Not now</button></>}>
        <ul className="tm-confirm" data-confirm-leader>
          <li>Makes our team, <b>{MAIN_NAME}</b>, with {ask ? nameOf(ask) : ''} as its Team Leader and first member.</li>
          <li>They pay our team prices from their next bill: <span className="tm-mono">{money(s.leads_monthly_cents)}</span> a month for Fresh leads, Servicing <span className="tm-mono">{money(s.servicing_cents)}</span> a month, setup {s.setup_fee_cents ? <span className="tm-mono">{money(s.setup_fee_cents)}</span> : 'waived'}. No team fee.</li>
          <li>Their account gets the team page: invite agents by email or text (they join {MAIN_NAME}), see how they do, and pay for things for them.</li>
        </ul>
      </Drawer>

      <h3 className="tm-h3">Team agents</h3>
      {d.teams.some(t => t.active) && (
        <div className="tm-row">
          <Select label="Add an agent" placeholder="Pick an agent" value={add.member} onChange={v => setAdd({ ...add, member: v })} options={free.map(a => ({ value: a.id, label: a.name }))} />
          <Select label="To team" placeholder="Pick a team" value={add.team} onChange={v => setAdd({ ...add, team: v })} options={d.teams.filter(t => t.active).map(t => ({ value: t.id, label: t.name }))} />
          <button type="button" className="tp-btn ov-ghost" disabled={!add.member || !add.team || busy} onClick={() => run(() => api.setMember(add.member, add.team), `${nameOf(add.member)} is on the team`)}>Add to team</button>
        </div>
      )}
      {d.members.length === 0 ? <Empty title="No team agents" sub="Agents join by invite, by request, or here." /> : (
        <div className="tm-scroll">
          <table className="tm-stats">
            <thead><tr><th scope="col">Agent</th><th scope="col">Clients</th><th scope="col">VA minutes</th><th scope="col">Number</th><th scope="col">Answer rate</th><th scope="col">Minutes this month</th><th scope="col">Registration</th><th scope="col" /></tr></thead>
            <tbody>{d.members.map(m => (
              <tr key={m.agent_id}>
                <th scope="row"><span className="tm-who"><Avatar name={m.name} />{m.name}</span><small className="tp-sub"> {m.how}</small></th>
                <td className="tm-mono">{m.clients ?? 0}</td>
                <td className="tm-mono">{m.va_minutes}</td>
                <td className="tm-mono">{m.number ? shownPhone(m.number.phone) : m.cell ? 'Not yet' : 'Phone not confirmed'}</td>
                <td className="tm-mono">{rate(answerRate(m))}<small className="tp-sub"> of {m.calls_30d}</small></td>
                <td className="tm-mono">{m.minutes_month}</td>
                <td>{m.number ? <span className="tm-reg">{REG_LAYERS.map(([k, label]) => <Chip key={k} tone={regTone(m.number.registration?.[k])}>{label}: {regWord(m.number.registration?.[k])}</Chip>)}</span> : '—'}</td>
                <td className="tm-acts">
                  {!m.number && <button type="button" className="fx-pillbtn" disabled={busy} onClick={() => run(() => api.ensureNumber(m.agent_id), 'Number added')}>Add number</button>}
                  {m.number?.twilio && <button type="button" className="fx-pillbtn" disabled={busy} onClick={() => run(() => api.register(m.number.id), 'Registration run again')}><RotateCcw size={13} aria-hidden="true" />Retry</button>}
                  <button type="button" className="fx-pillbtn" disabled={busy} onClick={() => run(() => api.setMember(m.agent_id, null), `${m.name} is off the team`)}>Remove</button>
                </td>
              </tr>
            ))}</tbody>
          </table>
        </div>
      )}
      <p className="tp-sub">Answer rate: calls the agent placed through their number in the last 30 days that connected. Branded Calling stays Waiting until Twilio approves it.</p>
    </>
  )
}
