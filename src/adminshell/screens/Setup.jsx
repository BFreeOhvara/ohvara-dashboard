import { Link, useNavigate, useParams } from 'react-router-dom'
import {
  BadgeCheck, Check, CircleDashed, MapPin, Megaphone, Copy, History, Hourglass, ExternalLink, Lock, Power, CircleX, CircleCheck, PhoneOutgoing, PauseCircle,
} from 'lucide-react'
import { useAdmSetup, useAdmActions, PLANS } from '../data'
import { Chip, Empty, useNote } from '../../template/kit'
import { RecordDrawer, Block } from '../../template/Record'
import { usd } from '../../template/motion'
import { firstDays } from '../../lib/priceBook.js'
import { ap } from '../paths'
import { OWNERS, SETUP_STAGES, CAMPAIGN_REQ, signupOf } from '../setup'
import '../p941.css'

// P866 — Setup (a top tab). P906: Setup = one ticket per agent who has PAID (setup fee + first days of lead spend).
// No adding agents or clients by hand: agents sign up and pay themselves, and appear here once they've paid. Each
// ticket is the agent's finished sign-up (P941: plan, spend, paid on, states, hours, transfers, read-only at the top),
// then a short checklist: Meta campaign created from the template with their agent ID (P1099: an admin makes it in Ads
// Manager and marks it made) → every launch check passes (P913, in plain words since P941) → Turn campaign on → done.
// Meta Ads Manager refuses to be shown inside other sites, so it opens in a new tab from a button on the ticket.
const money = usd()
const cents = usd(true)
const LEAD_WORD = { live: 'Appointments + live transfers', appointment: 'Appointments only' }
const planLine = c => [c.states.length ? c.states.join(', ') : 'States not set', c.plan ? PLANS[c.plan].label : 'No plan', c.spend ? `${money(c.spend)} a day` : null].filter(Boolean).join(' · ')
// Opened in a new tab: it refuses to be framed inside another site.
const EXTERNAL = [
  { key: 'meta', label: 'Open Meta Ads Manager', href: 'https://adsmanager.facebook.com/adsmanager/manage/campaigns' },
]
const copyText = (text, note, what) => { try { navigator.clipboard?.writeText(text) } catch { /* no clipboard: the toast still says it */ } note(`${what} copied`) }

// B. One ticket on the board.
function SetupCard({ c, i }) {
  const stage = SETUP_STAGES.find(s => s.key === c.stage)
  const owner = c.owner && OWNERS[c.owner]
  return (
    <article className={`fx-card adm-scard is-${stage.tone}`} style={{ '--i': i }}>
      <Link to={ap('setup', c.id)} className="fx-cover" aria-label={`Open ${c.name}'s ticket`} />
      <h3>{c.name}</h3>
      <p>{planLine(c)}</p>
      <div className="adm-scard-bar"><span className="fx-meter" aria-hidden="true"><i style={{ '--w': c.pct / 100 }} /></span><b className="adm-scard-pct tp-num" aria-label={`${c.pct}% done`}>{c.pct}%</b></div>
      <small className={`adm-scard-wait${c.warn ? ' is-warn' : ''}`}>{c.blocker ? <><Hourglass size={12} aria-hidden="true" />{c.blocker}</> : <><Check size={12} aria-hidden="true" />Every step done</>}</small>
      <footer className="adm-scard-f">{owner ? <>Next<Chip tone={owner.tone}>{owner.label}</Chip></> : <><BadgeCheck size={13} aria-hidden="true" />Done {c.liveOn}</>}</footer>
    </article>
  )
}

// The campaign step (P1099): an admin makes the agent's Meta campaign from the template in Ads Manager (their agent ID
// in the ad link), then marks it made here. Nothing waits on an outside engine.
function CampaignStep({ c }) {
  const [tone, word] = CAMPAIGN_REQ[c.req] || CAMPAIGN_REQ.none
  return (
    <div className="adm-req">
      <Megaphone size={16} aria-hidden="true" />
      <span className="tp-grow"><b>{c.campaignReq?.name || `Kinward · ${c.name} · ${c.agentRef}`}</b>
        <small>{c.req === 'none' ? 'Make it in Meta Ads Manager from the template, with their agent ID in the ad link' : `${word}${c.campaignReq?.at ? ` · ${c.campaignReq.at}` : ''}`}</small></span>
      <Chip tone={tone}>{word}</Chip>
      {c.req === 'none' && <CampaignButton c={c} primary />}
    </div>
  )
}

// P913 — the seatbelt. Every launch check is a tick with what's wrong when it fails; Turn campaign on stays locked until
// all pass. No skip button. A check that breaks after launch pauses the campaign and reopens the ticket here.
function LaunchChecks({ c }) {
  const { turnCampaignOn, placeTestCall } = useAdmActions()
  const note = useNote()
  const { list, ok, passed } = c.checks
  const on = c.done.includes('on') && ok
  const first = c.name.split(' ')[0]
  // P915: on real data the server checks every launch check again before it turns anything on (and says which fails).
  const turnOn = async () => {
    if (!turnCampaignOn) { note.bad('Turning a campaign on is not set up here yet'); return }
    const r = await turnCampaignOn(c.id)
    if (!c.real) note(`${c.name}'s campaign is on (sample: nothing is sent)`)
    else if (r) note(`${c.name}'s campaign is on.`)
  }
  // Real: the VAs are asked to call the test lead now (it rings the agent's own phone); the tick passes once it's logged.
  const testCall = async () => {
    const r = await placeTestCall?.(c.id)
    if (!c.real) note(`AI test call placed to ${c.name}'s own number (sample)`)
    else if (r) note(r.data?.already ? 'The test call is already logged' : `Asked ${r.data?.asked ?? 0} VA${r.data?.asked === 1 ? '' : 's'} to call ${first}'s test lead now`)
  }
  return (
    <Block title="Launch checks" sub={<span className="adm-checks-n">{passed} of {list.length} pass</span>}>
      {c.paused && <p className="adm-paused"><PauseCircle size={15} aria-hidden="true" /><span className="tp-grow"><b>Campaign paused, ticket reopened.</b> {c.checks.failed[0].why} It turns back on only once every check passes again.</span></p>}
      <ul className="adm-checks" aria-label="Launch checks">{list.map(x => (
        <li key={x.key} className={x.ok ? 'is-ok' : 'is-bad'}>
          {x.ok ? <CircleCheck size={16} aria-label="Passes" /> : <CircleX size={16} aria-label="Fails" />}
          <span className="tp-grow"><b>{x.label}</b><small>{x.text}{x.key === 'testCall' && !x.ok && c.launch?.testCallAsked ? ` VAs asked ${c.launch.testCallAsked}.` : ''}</small></span>
          {x.key === 'testCall' && !x.ok && c.launch?.testLead && <button type="button" className="fx-pillbtn" onClick={testCall}><PhoneOutgoing size={13} />Place test call</button>}
        </li>
      ))}</ul>
      {on
        ? <p className="adm-launch-lock"><Power size={14} aria-hidden="true" />Campaign on. It pauses by itself if a check breaks.</p>
        : <div className="tp-row tp-wrap">
          <button type="button" className="tp-primary fx-accent" disabled={!c.canLaunch} aria-disabled={!c.canLaunch} onClick={turnOn}>
            {c.canLaunch ? <Power size={16} /> : <Lock size={16} />}Turn campaign on
          </button>
          {!c.canLaunch && <span className="adm-launch-lock"><Lock size={13} aria-hidden="true" />{ok ? 'Create their campaign first.' : `Locked until all ${list.length} checks pass. Admins can't skip one.`}</span>}
        </div>}
    </Block>
  )
}

// P941 — the agent's finished sign-up, read-only at the top of the ticket.
// P955: with the products they picked; a ticket exists only with Leads (setup.js hasTicket).
function SignupBlock({ c }) {
  const s = signupOf(c, { plans: PLANS })
  return (
    <Block title="Their sign-up" sub="What they picked and paid for. Read-only.">
      <dl className="adm-su" data-testid="adm-signup">
        <div><dt>Agent</dt><dd>{c.name}</dd></div>
        <div className="is-wide"><dt>Products</dt><dd className="adm-su-chips" data-testid="adm-signup-products">{s.products.map(x => <Chip key={x.key} tone={x.tone}>{x.label}</Chip>)}<small>Leads paid: {s.via}</small></dd></div>
        <div><dt>Plan</dt><dd>{s.plan}</dd></div>
        <div><dt>Daily spend</dt><dd><span className="tp-money">{money(s.daily)}</span> a day</dd></div>
        <div><dt>Paid</dt><dd>{s.paid ? <>On {s.paid.short} · <span className="tp-money">{cents(s.paid.total)}</span><small>Setup <span className="tp-money">{money(s.paid.setup)}</span> · first month <span className="tp-money">{money(s.paid.plan)}</span> · {firstDays()} of leads <span className="tp-money">{cents(s.paid.leads)}</span></small></> : s.paidOn ? `On ${s.paidOn}` : 'Not yet'}</dd></div>
        <div className="is-wide"><dt>Licensed states</dt><dd className="adm-su-chips">{s.states.length ? s.states.map(x => <Chip key={x} tone="blue">{x}</Chip>) : 'None picked'}</dd></div>
        <div><dt>Hours</dt><dd>{s.hours || 'Not set'}</dd></div>
        <div><dt>Time zone</dt><dd>{s.tz || 'Not set'}</dd></div>
        <div><dt>Live transfers</dt><dd>{s.live ? 'Yes' : 'No, appointments only'}</dd></div>
      </dl>
    </Block>
  )
}

// C. The ticket: their sign-up, the checklist, the tools that open in a new tab, and the history.
function SetupDrawer({ id, onClose }) {
  const { data: list } = useAdmSetup()
  const { markLive } = useAdmActions()
  const note = useNote()
  const c = list.find(x => x.id === id)
  if (!c) return <RecordDrawer label="Not found" kicker="Setup" onClose={onClose} hero={<h2>No ticket here</h2>}><p className="fx-calm">There's no Setup ticket for this agent. Agents show here once they've paid.</p></RecordDrawer>
  const stage = SETUP_STAGES.find(s => s.key === c.stage)
  const paidOn = c.signup?.paidShort || c.paid?.short || c.paid?.on || c.since
  return (
    <RecordDrawer label={c.name} kicker={`Setup ticket · paid ${paidOn}`} tone={stage.tone} onClose={onClose}
      hero={<>
        <div className="fx-hero-top"><span className="fx-when"><BadgeCheck size={13} aria-hidden="true" />{stage.label}</span><Chip tone={c.owner ? OWNERS[c.owner].tone : 'green'}>{c.owner ? `Next: ${OWNERS[c.owner].label}` : 'Done'}</Chip></div>
        <h2>{c.name}</h2>
        <p><MapPin size={13} aria-hidden="true" />{c.city ? `${c.city}, ${c.state} · ` : ''}{planLine(c)} · {LEAD_WORD[c.lead] || LEAD_WORD.appointment}</p>
        <div className="fx-hero-bot"><b className="fx-hero-big tp-num">{c.count} of {c.total} steps</b><span className="adm-pctbig tp-num">{c.pct}%</span></div>
      </>}
      actions={<>
        {c.next?.key === 'campaign' && c.req === 'none' && <CampaignButton c={c} />}
        <button type="button" className="tp-primary fx-accent" disabled={!c.canLive} title={c.canLive ? undefined : 'Every other step first'} onClick={() => { markLive(c.id); note(`${c.name}'s ticket is done`) }}><BadgeCheck size={16} />Mark done</button>
      </>}>
      <SignupBlock c={c} />
      {c.blocker && <p className={`adm-blocker${c.warn ? ' is-warn' : ''}`}><Hourglass size={14} aria-hidden="true" /><span className="tp-grow">{c.blocker}</span><Chip tone={OWNERS[c.owner].tone}>{OWNERS[c.owner].label}</Chip></p>}
      <Block title="Checklist" sub={`${c.steps.filter(s => s.done).length} of ${c.steps.length} done`}>
        <ul className="adm-steps">{c.steps.map(s => (
          <li key={s.key} className={s.done ? 'is-done' : ''}>
            {s.done ? <Check size={15} aria-hidden="true" /> : <CircleDashed size={15} aria-hidden="true" />}
            <span className="tp-grow">{s.label}{!s.done && c.next?.key === s.key && <small>Next step</small>}
              {s.key === 'signup' && s.done && <small>Paid {paidOn}</small>}</span>
          </li>
        ))}</ul>
        <CampaignStep c={c} />
      </Block>
      {c.done.includes('campaign') && <LaunchChecks c={c} />}
      <Block title="How their leads find them" sub="The agent ID rides hidden in the ad link; the Meta campaign ID is the backup. Either one matches a lead to them.">
        <p className="adm-ticket-id">Agent ID <b className="tp-num">{c.agentRef}</b><button type="button" className="fx-pillbtn" onClick={() => copyText(c.agentRef, note, 'Agent ID')}><Copy size={13} />Copy</button></p>
        <p className="adm-ticket-id">Meta campaign ID <b className="tp-num">{c.launch?.campaignId || 'Not saved yet'}</b>{c.launch?.campaignId && <button type="button" className="fx-pillbtn" onClick={() => copyText(c.launch.campaignId, note, 'Campaign ID')}><Copy size={13} />Copy</button>}</p>
      </Block>
      <Block title="Open in a new tab" sub="Meta Ads Manager doesn't open inside other sites.">
        <div className="adm-ext">{EXTERNAL.map(x => <a key={x.key} className="tp-btn ov-ghost" href={x.href} target="_blank" rel="noopener noreferrer"><ExternalLink size={15} />{x.label}</a>)}</div>
      </Block>
      <Block title="History" aside={<History size={15} aria-hidden="true" />}>
        <ul className="adm-log">{c.log.map((l, i) => <li key={`${l.at}-${i}`}><b>{l.what}</b><small>{l.at} · {l.who}</small></li>)}{c.log.length === 0 && <li className="tp-sub">No changes yet.</li>}</ul>
      </Block>
    </RecordDrawer>
  )
}

function CampaignButton({ c, primary = false }) {
  const { markCampaignMade } = useAdmActions()
  const note = useNote()
  const mark = () => {
    if (!markCampaignMade) { note.bad('Marking a campaign made is not set up here yet'); return }
    markCampaignMade(c.id)
    note(`${c.name}'s campaign is marked made${c.real ? '' : ' (sample)'}`)
  }
  return <button type="button" className={primary ? 'tp-primary fx-accent' : 'tp-btn ov-ghost'} onClick={mark}><BadgeCheck size={15} />Mark campaign made</button>
}

export default function Setup() {
  const { id } = useParams()
  const navigate = useNavigate()
  const { data: list } = useAdmSetup()
  let card = 0
  return (
    <div className="tp-page fx-page adm-setup">
      {/* P867: the ticket board first (it fills the window, data-fold). P1099: the old readiness strip is gone. */}
      <div className="adm-setup-top" data-fold>
      <div className="adm-setup-tools">
        <span className="adm-setup-h"><h2 className="adm-sec-h">Paid agents to live</h2><small className="tp-sub">{list.filter(c => c.stage !== 'live').length} open tickets · {list.filter(c => c.stage === 'live').length} done this week · agents show here once they've paid</small></span>
      </div>
      <div className="fx-board adm-board4" role="region" aria-label="Setup tickets by step">
        {SETUP_STAGES.map((b, li) => {
          const rows = list.filter(c => c.stage === b.key)
          return (
            <section key={b.key} className={`fx-lane is-${b.tone}`} style={{ '--i': li }} aria-label={`${b.label}, ${rows.length}`}>
              <header className="fx-lane-h"><i aria-hidden="true" /><b>{b.label}</b><span>{rows.length}</span></header>
              <div className="fx-lane-b">
                {rows.map(c => <SetupCard key={c.id} c={c} i={card++} />)}
                {rows.length === 0 && <Empty title="Nobody here" sub={b.empty} />}
              </div>
            </section>
          )
        })}
      </div>
      </div>

      {id && <SetupDrawer id={id} onClose={() => navigate(ap('setup'))} />}
    </div>
  )
}
